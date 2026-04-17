/**
 * Veterinarian-only API: assigned pets, medical read views, limited writes, audit trail.
 * @param {import('express').Application} app
 */
export function registerVetRoutes(app, { query, getUserFromAuthHeader }) {
  /** Same rules as server.mjs — session user flags can disagree with DB after role changes. */
  function mysqlTinynBool(v) {
    if (v === true || v === 1) return true
    if (v === false || v === 0) return false
    if (typeof v === "bigint") return v === 1n
    if (typeof Buffer !== "undefined" && Buffer.isBuffer?.(v)) return v.length > 0 && v[0] === 1
    if (v == null) return false
    const s = String(v).trim().toLowerCase()
    if (s === "0" || s === "false" || s === "") return false
    if (s === "1" || s === "true") return true
    const n = Number(v)
    return n === 1
  }

  async function requireVet(req, res) {
    const user = await getUserFromAuthHeader(req)
    if (!user) {
      res.status(401).json({ error: "Unauthorized" })
      return null
    }
    const flagRows = await query("SELECT is_vet FROM users WHERE id = ? LIMIT 1", [user.id])
    const isVetInDb = flagRows.length > 0 && mysqlTinynBool(flagRows[0].is_vet)
    if (!isVetInDb) {
      res.status(403).json({ error: "Veterinarian access required." })
      return null
    }
    return { ...user, isVet: true }
  }

  async function logAudit(userId, action, entityType, entityId, detail) {
    await query(
      `INSERT INTO audit_log (user_id, action, entity_type, entity_id, detail) VALUES (?, ?, ?, ?, ?)`,
      [userId, action, entityType, entityId != null ? String(entityId) : null, detail != null ? String(detail).slice(0, 4000) : null],
    )
  }

  async function getShare(vetId, petId) {
    const rows = await query(
      `SELECT id, pet_id, owner_user_id, vet_user_id, allow_medical_notes
       FROM pet_vet_shares WHERE vet_user_id = ? AND pet_id = ? LIMIT 1`,
      [vetId, petId],
    )
    return rows[0] || null
  }

  function rowToPetCard(row, share) {
    const nextV = row.next_vaccine
    const lastC = row.last_checkup
    let needsAttention = false
    const hc = String(row.health_condition || "").trim()
    if (hc && hc.toLowerCase() !== "healthy") needsAttention = true
    if (String(row.status || "") === "Observational") needsAttention = true
    if (row.next_vaccine) {
      const d = new Date(row.next_vaccine)
      if (!Number.isNaN(d.getTime()) && d < new Date()) needsAttention = true
    }
    return {
      id: String(row.id),
      name: row.name,
      type: row.pet_type || row.species || "Other",
      breed: row.breed || "",
      age: row.age_years != null ? Number(row.age_years) : 0,
      weight: row.weight_kg != null ? Number(row.weight_kg) : 0,
      healthCondition: row.health_condition || undefined,
      status: row.status || "Active",
      photo: row.photo_url || undefined,
      lastCheckup: lastC || null,
      nextVaccine: nextV || null,
      allowMedicalNotes: Boolean(share?.allow_medical_notes),
      healthSummary: needsAttention ? "Needs Attention" : "Healthy",
      ownerName: row.owner_name || "",
    }
  }

  app.get("/api/vet/overview", async (req, res) => {
    try {
      const vet = await requireVet(req, res)
      if (!vet) return
      const pidRows = await query(
        `SELECT pet_id FROM pet_vet_shares WHERE vet_user_id = ?`,
        [vet.id],
      )
      const petIds = pidRows.map((r) => r.pet_id)
      const assignedCount = petIds.length
      let upcomingVaccinations = 0
      let pendingCheckups = 0
      let recentMedicalUpdates = 0
      if (petIds.length) {
        const placeholders = petIds.map(() => "?").join(",")
        const vaxRows = await query(
          `SELECT COUNT(*) AS c FROM vaccinations
           WHERE pet_id IN (${placeholders})
             AND status = 'Pending'
             AND next_due_date IS NOT NULL
             AND next_due_date <= DATE_ADD(CURDATE(), INTERVAL 30 DAY)`,
          petIds,
        )
        upcomingVaccinations = Number(vaxRows[0]?.c) || 0

        const apptRows = await query(
          `SELECT COUNT(*) AS c FROM appointments
           WHERE pet_id IN (${placeholders})
             AND status = 'Scheduled'
             AND appt_date <= DATE_ADD(CURDATE(), INTERVAL 14 DAY)`,
          petIds,
        )
        pendingCheckups = Number(apptRows[0]?.c) || 0

        const hrRows = await query(
          `SELECT COUNT(*) AS c FROM health_records
           WHERE pet_id IN (${placeholders}) AND created_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 14 DAY)`,
          petIds,
        )
        recentMedicalUpdates = Number(hrRows[0]?.c) || 0
      }
      res.json({
        assignedPetsCount: assignedCount,
        upcomingVaccinations,
        pendingCheckups,
        recentMedicalUpdates,
      })
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: e.message || "Overview failed." })
    }
  })

  app.get("/api/vet/pets", async (req, res) => {
    try {
      const vet = await requireVet(req, res)
      if (!vet) return
      const q = String(req.query?.q || "").trim().toLowerCase()
      let sql = `
        SELECT p.id, p.user_id, p.name, p.species, p.pet_type, p.breed, p.age_years, p.weight_kg,
               p.health_condition, p.status, p.photo_url, p.last_checkup, p.next_vaccine, p.created_at,
               u.name AS owner_name, s.allow_medical_notes
        FROM pet_vet_shares s
        INNER JOIN pets p ON p.id = s.pet_id
        INNER JOIN users u ON u.id = p.user_id
        WHERE s.vet_user_id = ?
      `
      const args = [vet.id]
      if (q) {
        sql += ` AND (LOWER(p.name) LIKE ? OR LOWER(p.breed) LIKE ? OR LOWER(p.pet_type) LIKE ?)`
        const like = `%${q}%`
        args.push(like, like, like)
      }
      sql += ` ORDER BY p.name ASC`
      const rows = await query(sql, args)
      res.json(rows.map((row) => rowToPetCard(row, { allow_medical_notes: row.allow_medical_notes })))
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: e.message || "Could not list pets." })
    }
  })

  app.get("/api/vet/pets/:id", async (req, res) => {
    try {
      const vet = await requireVet(req, res)
      if (!vet) return
      const petId = String(req.params.id || "")
      const share = await getShare(vet.id, petId)
      if (!share) return res.status(404).json({ error: "Pet not found or not shared with you." })
      const rows = await query(
        `SELECT p.id, p.user_id, p.name, p.species, p.pet_type, p.breed, p.age_years, p.weight_kg,
                p.health_condition, p.status, p.photo_url, p.last_checkup, p.next_vaccine, p.birthdate, p.created_at,
                u.name AS owner_name, u.email AS owner_email, s.allow_medical_notes
         FROM pet_vet_shares s
         INNER JOIN pets p ON p.id = s.pet_id
         INNER JOIN users u ON u.id = p.user_id
         WHERE s.vet_user_id = ? AND p.id = ? LIMIT 1`,
        [vet.id, petId],
      )
      if (!rows.length) return res.status(404).json({ error: "Not found." })
      const row = rows[0]
      res.json({
        ...rowToPetCard(row, share),
        ownerEmail: row.owner_email || "",
        birthdate: row.birthdate || null,
        allowMedicalNotes: Boolean(row.allow_medical_notes),
      })
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: e.message || "Could not load pet." })
    }
  })

  app.get("/api/vet/pets/:id/health-records", async (req, res) => {
    try {
      const vet = await requireVet(req, res)
      if (!vet) return
      const petId = String(req.params.id || "")
      const share = await getShare(vet.id, petId)
      if (!share) return res.status(404).json({ error: "Pet not found or not shared with you." })
      const from = String(req.query?.from || "").trim()
      const to = String(req.query?.to || "").trim()
      let sql = `
        SELECT h.id, h.pet_id, h.title, h.notes, h.record_date, h.created_at, h.record_type, h.pet_name
        FROM health_records h WHERE h.pet_id = ?
      `
      const args = [petId]
      if (from && to) {
        sql += ` AND h.record_date BETWEEN ? AND ?`
        args.push(from, to)
      } else if (from) {
        sql += ` AND h.record_date >= ?`
        args.push(from)
      } else if (to) {
        sql += ` AND h.record_date <= ?`
        args.push(to)
      }
      sql += ` ORDER BY h.record_date DESC, h.id DESC`
      const rows = await query(sql, args)
      res.json(
        rows.map((r) => ({
          id: String(r.id),
          petId: String(r.pet_id),
          petName: r.pet_name || "",
          type: r.record_type || "Check-up",
          date: r.record_date,
          notes: r.notes || "",
          createdAt: r.created_at,
        })),
      )
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: e.message || "Could not load records." })
    }
  })

  app.get("/api/vet/pets/:id/vaccinations", async (req, res) => {
    try {
      const vet = await requireVet(req, res)
      if (!vet) return
      const petId = String(req.params.id || "")
      const share = await getShare(vet.id, petId)
      if (!share) return res.status(404).json({ error: "Pet not found or not shared with you." })
      const rows = await query(
        `SELECT id, pet_id, pet_name, vaccine_name, date_given, next_due_date, status, notes
         FROM vaccinations WHERE pet_id = ? ORDER BY date_given DESC`,
        [petId],
      )
      res.json(
        rows.map((r) => ({
          id: String(r.id),
          petId: String(r.pet_id),
          petName: r.pet_name,
          vaccineName: r.vaccine_name,
          date: r.date_given,
          nextDueDate: r.next_due_date || null,
          status: r.status === "Done" || r.status === "Pending" ? r.status : "Pending",
          notes: r.notes || undefined,
        })),
      )
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: e.message || "Could not load vaccinations." })
    }
  })

  app.patch("/api/vet/vaccinations/:id", async (req, res) => {
    try {
      const vet = await requireVet(req, res)
      if (!vet) return
      const vaxId = String(req.params.id || "")
      const rows = await query(
        `SELECT v.id, v.pet_id FROM vaccinations v WHERE v.id = ? LIMIT 1`,
        [vaxId],
      )
      if (!rows.length) return res.status(404).json({ error: "Vaccination not found." })
      const petId = String(rows[0].pet_id)
      const share = await getShare(vet.id, petId)
      if (!share) return res.status(404).json({ error: "Not allowed for this pet." })

      const status = req.body?.status === "Done" ? "Done" : req.body?.status === "Pending" ? "Pending" : null
      const remarks = req.body?.remarks != null ? String(req.body.remarks).trim() : null
      const noteAppend = Boolean(req.body?.notesAppend)

      const sets = []
      const params = []
      if (status) {
        sets.push("status = ?")
        params.push(status)
      }
      if (remarks !== null) {
        if (noteAppend) {
          sets.push("notes = CONCAT(COALESCE(notes, ''), IF(COALESCE(notes,'')='','', CHAR(10)), ?)")
          params.push(`[Vet ${vet.name}] ${remarks}`)
        } else {
          sets.push("notes = ?")
          params.push(remarks || null)
        }
      }
      if (!sets.length) return res.status(400).json({ error: "Nothing to update." })

      params.push(vaxId)
      await query(`UPDATE vaccinations SET ${sets.join(", ")} WHERE id = ?`, params)

      const out = await query(`SELECT * FROM vaccinations WHERE id = ? LIMIT 1`, [vaxId])
      await logAudit(vet.id, "vaccination_update", "vaccination", vaxId, JSON.stringify({ petId, status, remarks }))
      const r = out[0]
      res.json({
        id: String(r.id),
        petId: String(r.pet_id),
        petName: r.pet_name,
        vaccineName: r.vaccine_name,
        date: r.date_given,
        nextDueDate: r.next_due_date || null,
        status: r.status === "Done" || r.status === "Pending" ? r.status : "Pending",
        notes: r.notes || undefined,
      })
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: e.message || "Update failed." })
    }
  })

  app.get("/api/vet/pets/:id/notes", async (req, res) => {
    try {
      const vet = await requireVet(req, res)
      if (!vet) return
      const petId = String(req.params.id || "")
      const share = await getShare(vet.id, petId)
      if (!share) return res.status(404).json({ error: "Pet not found or not shared with you." })
      const rows = await query(
        `SELECT n.id, n.pet_id, n.vet_user_id, n.note_kind, n.body, n.created_at, u.name AS vet_name
         FROM vet_health_notes n
         INNER JOIN users u ON u.id = n.vet_user_id
         WHERE n.pet_id = ?
         ORDER BY n.created_at DESC`,
        [petId],
      )
      res.json(
        rows.map((r) => ({
          id: String(r.id),
          petId: String(r.pet_id),
          vetUserId: String(r.vet_user_id),
          vetName: r.vet_name,
          noteKind: r.note_kind,
          body: r.body,
          createdAt: r.created_at,
        })),
      )
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: e.message || "Could not load notes." })
    }
  })

  app.post("/api/vet/pets/:id/notes", async (req, res) => {
    try {
      const vet = await requireVet(req, res)
      if (!vet) return
      const petId = String(req.params.id || "")
      const share = await getShare(vet.id, petId)
      if (!share) return res.status(404).json({ error: "Pet not found or not shared with you." })
      if (!share.allow_medical_notes) {
        return res.status(403).json({ error: "The owner has not allowed medical notes for this pet." })
      }
      const rawKind = String(req.body?.noteKind || "observation").toLowerCase()
      const noteKind = ["diagnosis", "observation", "recommendation"].includes(rawKind) ? rawKind : "observation"
      const body = String(req.body?.body || "").trim()
      if (!body) return res.status(400).json({ error: "Note body is required." })

      const ins = await query(
        `INSERT INTO vet_health_notes (pet_id, vet_user_id, note_kind, body) VALUES (?, ?, ?, ?)`,
        [petId, vet.id, noteKind, body],
      )
      const nid = ins.insertId
      await logAudit(vet.id, "vet_note_create", "vet_health_note", String(nid), JSON.stringify({ petId, noteKind }))
      const rows = await query(
        `SELECT n.id, n.pet_id, n.vet_user_id, n.note_kind, n.body, n.created_at, u.name AS vet_name
         FROM vet_health_notes n INNER JOIN users u ON u.id = n.vet_user_id WHERE n.id = ? LIMIT 1`,
        [nid],
      )
      const r = rows[0]
      res.status(201).json({
        id: String(r.id),
        petId: String(r.pet_id),
        vetUserId: String(r.vet_user_id),
        vetName: r.vet_name,
        noteKind: r.note_kind,
        body: r.body,
        createdAt: r.created_at,
      })
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: e.message || "Could not save note." })
    }
  })

  app.get("/api/vet/vaccinations/upcoming", async (req, res) => {
    try {
      const vet = await requireVet(req, res)
      if (!vet) return
      const rows = await query(
        `SELECT v.id, v.pet_id, v.pet_name, v.vaccine_name, v.date_given, v.next_due_date, v.status, v.notes, p.name AS pet_display_name
         FROM pet_vet_shares s
         INNER JOIN vaccinations v ON v.pet_id = s.pet_id
         INNER JOIN pets p ON p.id = v.pet_id
         WHERE s.vet_user_id = ?
           AND v.status = 'Pending'
           AND v.next_due_date IS NOT NULL
           AND v.next_due_date <= DATE_ADD(CURDATE(), INTERVAL 90 DAY)
         ORDER BY v.next_due_date ASC
         LIMIT 100`,
        [vet.id],
      )
      res.json(
        rows.map((r) => ({
          id: String(r.id),
          petId: String(r.pet_id),
          petName: r.pet_display_name || r.pet_name,
          vaccineName: r.vaccine_name,
          date: r.date_given,
          nextDueDate: r.next_due_date || null,
          status: r.status,
          notes: r.notes || undefined,
        })),
      )
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: e.message || "Could not load upcoming vaccinations." })
    }
  })

  app.get("/api/vet/appointments", async (req, res) => {
    try {
      const vet = await requireVet(req, res)
      if (!vet) return
      const rows = await query(
        `SELECT a.id, a.pet_id, a.pet_name, a.reason, a.appt_date, a.appt_time, a.notes, a.status, p.name AS pet_display_name
         FROM pet_vet_shares s
         INNER JOIN appointments a ON a.pet_id = s.pet_id
         INNER JOIN pets p ON p.id = a.pet_id
         WHERE s.vet_user_id = ?
         ORDER BY a.appt_date ASC, a.appt_time ASC
         LIMIT 200`,
        [vet.id],
      )
      res.json(
        rows.map((r) => ({
          id: String(r.id),
          petId: String(r.pet_id),
          petName: r.pet_display_name || r.pet_name,
          reason: r.reason,
          date: r.appt_date,
          time: r.appt_time,
          notes: r.notes || undefined,
          status: r.status,
        })),
      )
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: e.message || "Could not load appointments." })
    }
  })

  app.get("/api/vet/notifications", async (req, res) => {
    try {
      const vet = await requireVet(req, res)
      if (!vet) return
      const alerts = []
      const pidRows = await query(`SELECT pet_id FROM pet_vet_shares WHERE vet_user_id = ?`, [vet.id])
      const petIds = pidRows.map((r) => r.pet_id)
      if (petIds.length) {
        const ph = petIds.map(() => "?").join(",")
        const missed = await query(
          `SELECT v.id, v.pet_name, v.vaccine_name, v.next_due_date, p.name AS pet_name
           FROM vaccinations v
           INNER JOIN pets p ON p.id = v.pet_id
           WHERE v.pet_id IN (${ph})
             AND v.status = 'Pending'
             AND v.next_due_date IS NOT NULL
             AND v.next_due_date < CURDATE()`,
          petIds,
        )
        for (const m of missed) {
          alerts.push({
            id: `mv-${m.id}`,
            title: "Missed vaccination due date",
            message: `${m.pet_name} — ${m.vaccine_name} was due ${m.next_due_date}`,
            type: "warning",
            createdAt: new Date().toISOString(),
          })
        }
        const upcoming = await query(
          `SELECT v.id, v.pet_name, v.vaccine_name, v.next_due_date, p.name AS pet_name
           FROM vaccinations v
           INNER JOIN pets p ON p.id = v.pet_id
           WHERE v.pet_id IN (${ph})
             AND v.status = 'Pending'
             AND v.next_due_date IS NOT NULL
             AND v.next_due_date >= CURDATE()
             AND v.next_due_date <= DATE_ADD(CURDATE(), INTERVAL 14 DAY)`,
          petIds,
        )
        for (const u of upcoming) {
          alerts.push({
            id: `uv-${u.id}`,
            title: "Upcoming vaccination",
            message: `${u.pet_name} — ${u.vaccine_name} due ${u.next_due_date}`,
            type: "info",
            createdAt: new Date().toISOString(),
          })
        }
        const overdueAppt = await query(
          `SELECT a.id, a.pet_name, a.reason, a.appt_date, p.name AS pet_name
           FROM appointments a
           INNER JOIN pets p ON p.id = a.pet_id
           WHERE a.pet_id IN (${ph})
             AND a.status = 'Scheduled'
             AND a.appt_date < CURDATE()`,
          petIds,
        )
        for (const a of overdueAppt) {
          alerts.push({
            id: `oa-${a.id}`,
            title: "Missed checkup / appointment",
            message: `${a.pet_name} — ${a.reason} (${a.appt_date})`,
            type: "warning",
            createdAt: new Date().toISOString(),
          })
        }
      }
      res.json(alerts)
    } catch (e) {
      console.error(e)
      res.status(500).json({ error: e.message || "Notifications failed." })
    }
  })
}
