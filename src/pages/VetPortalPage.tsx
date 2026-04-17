import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ViewType } from '@/types';
import { toast } from 'sonner';
import { apiJson } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import {
  Activity,
  Calendar,
  Camera,
  ClipboardList,
  HeartPulse,
  Syringe,
  StickyNote,
} from 'lucide-react';

const FOCUS_KEY = 'vetFocusPetId';

function isVetAccessDenied(e: unknown) {
  return String(e).includes('Veterinarian access required');
}

interface VetPetCard {
  id: string;
  name: string;
  type: string;
  breed: string;
  age: number;
  healthSummary: string;
  photo?: string;
  allowMedicalNotes: boolean;
  ownerName?: string;
}

interface Overview {
  assignedPetsCount: number;
  upcomingVaccinations: number;
  pendingCheckups: number;
  recentMedicalUpdates: number;
}

interface HealthRec {
  id: string;
  type: string;
  date: string;
  notes: string;
  createdAt: string;
}

interface VaxRow {
  id: string;
  petId: string;
  petName: string;
  vaccineName: string;
  date: string;
  nextDueDate?: string | null;
  status: string;
  notes?: string;
}

interface VetNoteRow {
  id: string;
  noteKind: string;
  body: string;
  createdAt: string;
  vetName: string;
}

interface ApptRow {
  id: string;
  petName: string;
  reason: string;
  date: string;
  time: string;
  status: string;
}

interface VetPortalPageProps {
  currentView: ViewType;
  onNavigate: (view: ViewType) => void;
  searchQuery: string;
}

export default function VetPortalPage({ currentView, onNavigate, searchQuery }: VetPortalPageProps) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [pets, setPets] = useState<VetPetCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [focusPetId, setFocusPetId] = useState<string>(() => sessionStorage.getItem(FOCUS_KEY) || '');
  const [records, setRecords] = useState<HealthRec[]>([]);
  const [vaxList, setVaxList] = useState<VaxRow[]>([]);
  const [upcomingVax, setUpcomingVax] = useState<VaxRow[]>([]);
  const [notes, setNotes] = useState<VetNoteRow[]>([]);
  const [appts, setAppts] = useState<ApptRow[]>([]);
  const [recordFrom, setRecordFrom] = useState('');
  const [recordTo, setRecordTo] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [noteKind, setNoteKind] = useState('observation');
  const [vaxRemarks, setVaxRemarks] = useState<Record<string, string>>({});

  const loadPets = useCallback(async () => {
    const q = searchQuery.trim();
    const path = q ? `/api/vet/pets?q=${encodeURIComponent(q)}` : '/api/vet/pets';
    const raw = await apiJson<VetPetCard[]>(path);
    setPets(Array.isArray(raw) ? raw : []);
  }, [searchQuery]);

  const refreshOverview = useCallback(async () => {
    const o = await apiJson<Overview>('/api/vet/overview');
    setOverview(o);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        if (currentView === 'vet-dashboard') {
          const o = await apiJson<Overview>('/api/vet/overview');
          if (!cancelled) setOverview(o);
        }
        if (
          ['vet-dashboard', 'vet-assigned', 'vet-records', 'vet-notes', 'vet-vaccinations'].includes(
            currentView,
          )
        ) {
          await loadPets();
        }
        if (currentView === 'vet-records' && focusPetId) {
          const qs =
            recordFrom && recordTo
              ? `?from=${encodeURIComponent(recordFrom)}&to=${encodeURIComponent(recordTo)}`
              : '';
          const r = await apiJson<HealthRec[]>(`/api/vet/pets/${focusPetId}/health-records${qs}`);
          if (!cancelled) setRecords(Array.isArray(r) ? r : []);
        }
        if (currentView === 'vet-vaccinations') {
          const u = await apiJson<VaxRow[]>('/api/vet/vaccinations/upcoming');
          if (!cancelled) setUpcomingVax(Array.isArray(u) ? u : []);
          if (focusPetId) {
            const v = await apiJson<VaxRow[]>(`/api/vet/pets/${focusPetId}/vaccinations`);
            if (!cancelled) setVaxList(Array.isArray(v) ? v : []);
          } else {
            if (!cancelled) setVaxList([]);
          }
        }
        if (currentView === 'vet-notes' && focusPetId) {
          const n = await apiJson<VetNoteRow[]>(`/api/vet/pets/${focusPetId}/notes`);
          if (!cancelled) setNotes(Array.isArray(n) ? n : []);
        } else if (currentView === 'vet-notes') {
          if (!cancelled) setNotes([]);
        }
        if (currentView === 'vet-appointments') {
          const a = await apiJson<ApptRow[]>('/api/vet/appointments');
          if (!cancelled) setAppts(Array.isArray(a) ? a : []);
        }
      } catch (e) {
        if (!cancelled && !isVetAccessDenied(e)) {
          toast.error('Could not load vet data', { description: String(e) });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [currentView, focusPetId, loadPets, recordFrom, recordTo]);

  useEffect(() => {
    if (!pets.length) return;
    if (!focusPetId || !pets.some((p) => p.id === focusPetId)) {
      const first = pets[0].id;
      setFocusPetId(first);
      sessionStorage.setItem(FOCUS_KEY, first);
    }
  }, [pets, focusPetId]);

  const focusPet = useMemo(() => pets.find((p) => p.id === focusPetId), [pets, focusPetId]);

  const setFocus = (id: string) => {
    setFocusPetId(id);
    sessionStorage.setItem(FOCUS_KEY, id);
  };

  const openPet = (id: string) => {
    setFocus(id);
    onNavigate('vet-records');
  };

  const submitNote = async () => {
    if (!focusPetId || !noteBody.trim()) {
      toast.error('Choose a pet and enter a note.');
      return;
    }
    try {
      await apiJson(`/api/vet/pets/${focusPetId}/notes`, {
        method: 'POST',
        body: JSON.stringify({ noteKind, body: noteBody.trim() }),
      });
      toast.success('Note saved');
      setNoteBody('');
      const n = await apiJson<VetNoteRow[]>(`/api/vet/pets/${focusPetId}/notes`);
      setNotes(Array.isArray(n) ? n : []);
    } catch (e) {
      if (!isVetAccessDenied(e)) toast.error('Could not save note', { description: String(e) });
    }
  };

  const patchVax = async (id: string, status: 'Done' | 'Pending') => {
    try {
      const remarks = vaxRemarks[id]?.trim();
      await apiJson(`/api/vet/vaccinations/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status,
          remarks: remarks || undefined,
          notesAppend: true,
        }),
      });
      toast.success(status === 'Done' ? 'Marked as completed' : 'Updated');
      setVaxRemarks((prev) => ({ ...prev, [id]: '' }));
      const u = await apiJson<VaxRow[]>('/api/vet/vaccinations/upcoming');
      setUpcomingVax(Array.isArray(u) ? u : []);
      if (focusPetId) {
        const v = await apiJson<VaxRow[]>(`/api/vet/pets/${focusPetId}/vaccinations`);
        setVaxList(Array.isArray(v) ? v : []);
      }
      await refreshOverview();
    } catch (e) {
      if (!isVetAccessDenied(e)) toast.error('Update failed', { description: String(e) });
    }
  };

  if (loading && !overview && currentView === 'vet-dashboard') {
    return <p className="text-sm text-[#64748b]">Loading dashboard…</p>;
  }

  if (currentView === 'vet-dashboard') {
    return (
      <div className="space-y-8">
        <div>
          <h1 className="text-2xl font-semibold text-[#0f172a]">Practice overview</h1>
          <p className="text-[#64748b] mt-1">Assigned pets and time-sensitive care items.</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <SummaryCard
            icon={<HeartPulse className="w-5 h-5" />}
            label="Assigned pets"
            value={overview?.assignedPetsCount ?? 0}
            accent="from-[#ecfdf5] to-white border-[#a7f3d0]"
          />
          <SummaryCard
            icon={<Syringe className="w-5 h-5" />}
            label="Upcoming vaccinations"
            value={overview?.upcomingVaccinations ?? 0}
            accent="from-[#eff6ff] to-white border-[#93c5fd]"
          />
          <SummaryCard
            icon={<Calendar className="w-5 h-5" />}
            label="Pending checkups"
            value={overview?.pendingCheckups ?? 0}
            accent="from-[#fffbeb] to-white border-[#fcd34d]"
          />
          <SummaryCard
            icon={<Activity className="w-5 h-5" />}
            label="Recent medical updates"
            value={overview?.recentMedicalUpdates ?? 0}
            accent="from-[#f5f3ff] to-white border-[#c4b5fd]"
          />
        </div>
        <Card className="border-[#C8E6D0] shadow-sm">
          <CardHeader>
            <CardTitle className="text-lg text-[#0f172a]">Quick actions</CardTitle>
            <CardDescription>Jump to workflows for shared patients.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            <Button
              type="button"
              className="bg-[#0d9488] hover:bg-[#0f766e]"
              onClick={() => onNavigate('vet-assigned')}
            >
              View assigned pets
            </Button>
            <Button type="button" variant="outline" className="border-[#0d9488] text-[#0f766e]" onClick={() => onNavigate('vet-vaccinations')}>
              Vaccination queue
            </Button>
            <Button type="button" variant="outline" onClick={() => onNavigate('vet-appointments')}>
              Appointments
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (currentView === 'vet-assigned') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold text-[#0f172a]">Assigned pets</h1>
          <p className="text-[#64748b] mt-1">Patients shared with you by their owners.</p>
        </div>
        {loading && <p className="text-sm text-[#64748b]">Loading…</p>}
        {!loading && !pets.length && (
          <Card className="border-[#e2e8f0]">
            <CardContent className="py-12 text-center text-[#64748b]">
              No pets are shared with your account yet. Owners can add your clinic email from My Pets.
            </CardContent>
          </Card>
        )}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {pets.map((pet) => (
            <Card key={pet.id} className="border-[#C8E6D0] overflow-hidden shadow-[0_8px_30px_rgba(13,148,136,0.08)]">
              <div className="h-40 bg-gradient-to-br from-[#ecfdf5] to-[#e0f2fe] relative">
                {pet.photo ? (
                  <img src={pet.photo} alt="" className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-[#94a3b8]">
                    <Camera className="w-10 h-10" />
                  </div>
                )}
                <Badge
                  className={`absolute top-3 right-3 ${
                    pet.healthSummary === 'Needs Attention'
                      ? 'bg-amber-500 hover:bg-amber-500'
                      : 'bg-[#0d9488] hover:bg-[#0d9488]'
                  }`}
                >
                  {pet.healthSummary}
                </Badge>
              </div>
              <CardHeader className="pb-2">
                <CardTitle className="text-lg">{pet.name}</CardTitle>
                <CardDescription>
                  {pet.type} · {pet.breed} · {pet.age} yr
                  {pet.ownerName ? ` · Owner: ${pet.ownerName}` : ''}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2 pt-0">
                <Button type="button" size="sm" className="bg-[#0d9488]" onClick={() => openPet(pet.id)}>
                  View details
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!pet.allowMedicalNotes}
                  title={!pet.allowMedicalNotes ? 'Owner has not enabled medical notes' : ''}
                  onClick={() => {
                    setFocus(pet.id);
                    onNavigate('vet-notes');
                  }}
                >
                  <StickyNote className="w-4 h-4 mr-1" />
                  Add note
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  if (currentView === 'vet-records') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold text-[#0f172a]">Medical records</h1>
          <p className="text-[#64748b] mt-1">Read-only timeline from owner-entered records (audit on vet actions is separate).</p>
        </div>
        <div className="flex flex-col md:flex-row gap-4 items-start md:items-end">
          <div className="space-y-2 min-w-[200px]">
            <Label>Patient</Label>
            <Select value={focusPetId} onValueChange={(v) => setFocus(v)}>
              <SelectTrigger className="rounded-xl">
                <SelectValue placeholder="Select pet" />
              </SelectTrigger>
              <SelectContent>
                {pets.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex gap-2 flex-wrap">
            <div className="space-y-2">
              <Label>From</Label>
              <Input type="date" value={recordFrom} onChange={(e) => setRecordFrom(e.target.value)} className="rounded-xl" />
            </div>
            <div className="space-y-2">
              <Label>To</Label>
              <Input type="date" value={recordTo} onChange={(e) => setRecordTo(e.target.value)} className="rounded-xl" />
            </div>
            <Button
              type="button"
              variant="secondary"
              className="mt-6 md:mt-0"
              onClick={async () => {
                if (!focusPetId) return;
                try {
                  const qs =
                    recordFrom && recordTo
                      ? `?from=${encodeURIComponent(recordFrom)}&to=${encodeURIComponent(recordTo)}`
                      : '';
                  const r = await apiJson<HealthRec[]>(`/api/vet/pets/${focusPetId}/health-records${qs}`);
                  setRecords(Array.isArray(r) ? r : []);
                } catch (e) {
                  if (!isVetAccessDenied(e)) toast.error(String(e));
                }
              }}
            >
              Apply filter
            </Button>
          </div>
        </div>
        {!focusPet && <p className="text-sm text-amber-700">Select a shared pet to view records.</p>}
        {focusPet && (
          <div className="relative border-l-2 border-[#0d9488]/30 ml-3 space-y-6 pl-8">
            {records.map((r) => (
              <div key={r.id} className="relative">
                <span className="absolute -left-[23px] top-1 w-3 h-3 rounded-full bg-[#0d9488] ring-4 ring-[#ecfdf5]" />
                <div className="bg-white rounded-xl border border-[#e2e8f0] p-4 shadow-sm">
                  <div className="flex flex-wrap items-center gap-2 mb-2">
                    <Badge variant="outline" className="border-[#0d9488] text-[#0f766e]">
                      {r.type}
                    </Badge>
                    <span className="text-sm text-[#64748b]">{r.date}</span>
                  </div>
                  <p className="text-[#0f172a] whitespace-pre-wrap">{r.notes || '—'}</p>
                </div>
              </div>
            ))}
            {!records.length && (
              <p className="text-sm text-[#64748b]">No records in this range.</p>
            )}
          </div>
        )}
      </div>
    );
  }

  if (currentView === 'vet-vaccinations') {
    return (
      <div className="space-y-8">
        <div>
          <h1 className="text-2xl font-semibold text-[#0f172a]">Vaccinations</h1>
          <p className="text-[#64748b] mt-1">Upcoming doses across assigned pets, and per-patient history.</p>
        </div>
        <Card className="border-[#bae6fd]">
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2">
              <Syringe className="w-5 h-5 text-[#2563eb]" />
              Upcoming &amp; due (90 days)
            </CardTitle>
            <CardDescription>Mark completed and add remarks — changes are audited.</CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Pet</TableHead>
                  <TableHead>Vaccine</TableHead>
                  <TableHead>Due</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {upcomingVax.map((v) => (
                  <TableRow key={v.id}>
                    <TableCell className="font-medium">{v.petName}</TableCell>
                    <TableCell>{v.vaccineName}</TableCell>
                    <TableCell>{v.nextDueDate || '—'}</TableCell>
                    <TableCell>
                      <Badge variant={v.status === 'Done' ? 'default' : 'secondary'}>{v.status}</Badge>
                    </TableCell>
                    <TableCell className="text-right space-y-2">
                      <Input
                        placeholder="Remarks (optional)"
                        value={vaxRemarks[v.id] || ''}
                        onChange={(e) => setVaxRemarks((prev) => ({ ...prev, [v.id]: e.target.value }))}
                        className="max-w-[220px] ml-auto"
                      />
                      {v.status !== 'Done' && (
                        <Button
                          type="button"
                          size="sm"
                          className="bg-[#2563eb]"
                          onClick={() => patchVax(v.id, 'Done')}
                        >
                          Mark completed
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
                {!upcomingVax.length && (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center text-[#64748b] py-8">
                      No pending vaccinations in the next 90 days.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <div>
          <h2 className="text-lg font-semibold text-[#0f172a] mb-3">Patient history</h2>
          <div className="max-w-xs mb-4">
            <Label>Pet</Label>
            <Select value={focusPetId} onValueChange={(v) => setFocus(v)}>
              <SelectTrigger className="rounded-xl mt-1">
                <SelectValue placeholder="Select pet" />
              </SelectTrigger>
              <SelectContent>
                {pets.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Vaccine</TableHead>
                <TableHead>Given</TableHead>
                <TableHead>Next due</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {vaxList.map((v) => (
                <TableRow key={v.id}>
                  <TableCell>{v.vaccineName}</TableCell>
                  <TableCell>{v.date}</TableCell>
                  <TableCell>{v.nextDueDate || '—'}</TableCell>
                  <TableCell>{v.status}</TableCell>
                </TableRow>
              ))}
              {!vaxList.length && (
                <TableRow>
                  <TableCell colSpan={4} className="text-center text-[#64748b] py-6">
                    {focusPetId ? 'No vaccination rows for this pet.' : 'Select a pet.'}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </div>
    );
  }

  if (currentView === 'vet-notes') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold text-[#0f172a]">Health notes</h1>
          <p className="text-[#64748b] mt-1">
            Professional observations — not a prescription unless the practice enables it elsewhere.
          </p>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          <Card className="border-[#C8E6D0]">
            <CardHeader>
              <CardTitle className="text-base">Add note</CardTitle>
              <CardDescription>
                {focusPet?.allowMedicalNotes === false
                  ? 'The owner has disabled medical notes for this patient.'
                  : 'Diagnosis-style wording should follow your clinic standards.'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label>Patient</Label>
                <Select value={focusPetId} onValueChange={(v) => setFocus(v)}>
                  <SelectTrigger className="rounded-xl">
                    <SelectValue placeholder="Select pet" />
                  </SelectTrigger>
                  <SelectContent>
                    {pets.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Category</Label>
                <Select value={noteKind} onValueChange={setNoteKind}>
                  <SelectTrigger className="rounded-xl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="diagnosis">Diagnosis / assessment</SelectItem>
                    <SelectItem value="observation">Observation</SelectItem>
                    <SelectItem value="recommendation">Recommendation</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Note</Label>
                <Textarea
                  value={noteBody}
                  onChange={(e) => setNoteBody(e.target.value)}
                  rows={5}
                  className="rounded-xl"
                  disabled={focusPet?.allowMedicalNotes === false}
                  placeholder="Clinical observations, follow-up items…"
                />
              </div>
              <Button
                type="button"
                className="bg-[#0d9488]"
                disabled={!focusPetId || focusPet?.allowMedicalNotes === false}
                onClick={submitNote}
              >
                Save note
              </Button>
            </CardContent>
          </Card>
          <div>
            <h2 className="text-sm font-semibold text-[#64748b] uppercase tracking-wide mb-3">Timeline</h2>
            <div className="space-y-4">
              {notes.map((n) => (
                <Card key={n.id} className="border-[#e2e8f0]">
                  <CardContent className="pt-4">
                    <div className="flex justify-between gap-2 mb-2">
                      <Badge variant="outline">{n.noteKind}</Badge>
                      <span className="text-xs text-[#94a3b8]">{new Date(n.createdAt).toLocaleString()}</span>
                    </div>
                    <p className="text-sm text-[#64748b] mb-1">{n.vetName}</p>
                    <p className="text-[#0f172a] whitespace-pre-wrap">{n.body}</p>
                  </CardContent>
                </Card>
              ))}
              {!notes.length && (
                <p className="text-sm text-[#64748b]">No vet notes for this patient yet.</p>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (currentView === 'vet-appointments') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold text-[#0f172a]">Appointments</h1>
          <p className="text-[#64748b] mt-1">Scheduled visits for pets shared with you.</p>
        </div>
        <Card className="border-[#C8E6D0]">
          <CardContent className="p-0 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Pet</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Time</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {appts.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell className="font-medium">{a.petName}</TableCell>
                    <TableCell>{a.reason}</TableCell>
                    <TableCell>{a.date}</TableCell>
                    <TableCell>{a.time}</TableCell>
                    <TableCell>{a.status}</TableCell>
                  </TableRow>
                ))}
                {!appts.length && (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center text-[#64748b] py-10">
                      No appointments for assigned pets.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 text-[#64748b]">
      <ClipboardList className="w-5 h-5" />
      <span>Select a section from the sidebar.</span>
    </div>
  );
}

function SummaryCard({
  icon,
  label,
  value,
  accent,
}: {
  icon: ReactNode;
  label: string;
  value: number;
  accent: string;
}) {
  return (
    <Card className={`border bg-gradient-to-br shadow-sm ${accent}`}>
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-sm font-medium text-[#64748b]">{label}</CardTitle>
        <div className="text-[#0d9488]">{icon}</div>
      </CardHeader>
      <CardContent>
        <p className="text-3xl font-semibold text-[#0f172a]">{value}</p>
      </CardContent>
    </Card>
  );
}
