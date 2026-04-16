import { useState, useEffect, useRef } from 'react';
import type { ViewType, Pet } from '@/types';
import { apiJson } from '@/lib/api';
import { petFromApi } from '@/lib/models';
import { Calendar, Clock, Shield, RefreshCw, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { toast } from 'sonner';

gsap.registerPlugin(ScrollTrigger);

interface AddAppointmentPageProps {
  onNavigate: (view: ViewType) => void;
}

export default function AddAppointmentPage({ onNavigate }: AddAppointmentPageProps) {
  const sectionRef = useRef<HTMLDivElement>(null);
  const [pets, setPets] = useState<Pet[]>([]);
  const [selectedPet, setSelectedPet] = useState<string>('');
  const [reason, setReason] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const raw = await apiJson<Record<string, unknown>[]>('/api/pets');
        const list = raw.map(petFromApi);
        setPets(list);
        if (list.length) setSelectedPet(list[0].id);
      } catch {
        toast.error('Could not load pets');
      }
    })();
  }, []);

  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.fromTo('.appointment-header',
        { y: -20, opacity: 0 },
        { 
          y: 0, 
          opacity: 1,
          duration: 0.5,
          scrollTrigger: {
            trigger: sectionRef.current,
            start: 'top 80%',
            toggleActions: 'play none none reverse'
          }
        }
      );

      gsap.fromTo('.form-card',
        { y: 50, opacity: 0 },
        { 
          y: 0, 
          opacity: 1,
          duration: 0.5,
          scrollTrigger: {
            trigger: '.form-card',
            start: 'top 85%',
            toggleActions: 'play none none reverse'
          }
        }
      );

      gsap.fromTo('.info-card',
        { y: 30, opacity: 0 },
        { 
          y: 0, 
          opacity: 1,
          duration: 0.5,
          stagger: 0.08,
          scrollTrigger: {
            trigger: '.info-cards',
            start: 'top 85%',
            toggleActions: 'play none none reverse'
          }
        }
      );
    }, sectionRef);

    return () => ctx.revert();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pets.length || !selectedPet) {
      toast.error('Add a pet first');
      return;
    }
    setIsSubmitting(true);
    try {
      await apiJson('/api/appointments', {
        method: 'POST',
        body: JSON.stringify({
          petId: selectedPet,
          reason,
          date,
          time,
          notes,
        }),
      });
      toast.success('Appointment scheduled!', {
        description: 'Saved to your database and visible on Schedule.',
      });
      onNavigate('schedule');
    } catch (err) {
      toast.error('Could not save', { description: String(err) });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!pets.length) {
    return (
      <div ref={sectionRef} className="space-y-6 max-w-4xl">
        <div className="appointment-header mb-4">
          <h1 className="text-2xl font-semibold text-[#1A202C] mb-1">Schedule Appointment</h1>
          <p className="text-[#5A6B7A] mb-4">Add at least one pet before booking an appointment.</p>
          <Button type="button" onClick={() => onNavigate('add-pet')} className="bg-[#2B6CB0] text-white rounded-xl">
            Add a pet
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div ref={sectionRef} className="space-y-6 max-w-4xl">
      {/* Header */}
      <div className="appointment-header">
        <div className="flex items-center gap-2 text-sm text-[#5A6B7A] mb-2">
          <button onClick={() => onNavigate('schedule')} className="hover:text-[#1A202C]">
            Schedule
          </button>
          <span>›</span>
          <span className="text-[#2B6CB0]">Add Appointment</span>
        </div>
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-2xl font-semibold text-[#1A202C] mb-1">Schedule Appointment</h1>
            <p className="text-[#5A6B7A]">Book a clinical slot for pet care services and medical examinations.</p>
          </div>
          <div className="hidden sm:flex items-center gap-3 bg-[#EAF2FF] rounded-xl px-4 py-3">
            <div className="w-10 h-10 bg-white rounded-lg flex items-center justify-center">
              <Calendar className="w-5 h-5 text-[#2B6CB0]" />
            </div>
            <div>
              <p className="text-xs text-[#5A6B7A]">AVAILABILITY</p>
              <p className="font-semibold text-[#1A202C]">12 Slots Open Today</p>
            </div>
          </div>
        </div>
      </div>

      {/* Form */}
      <form onSubmit={handleSubmit}>
        <div className="form-card bg-white rounded-[18px] p-6 shadow-[0_10px_30px_rgba(30,60,90,0.08)]">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Select Pet */}
            <div className="space-y-2">
              <Label className="text-sm font-medium text-[#1A202C]">Select Pet</Label>
              <select
                value={selectedPet}
                onChange={(e) => setSelectedPet(e.target.value)}
                className="w-full h-12 bg-[#F3F7FB] border border-[#D6E3F0] rounded-xl px-3 text-[#1A202C] focus:border-[#2B6CB0] focus:ring-[#2B6CB0]"
              >
                <option value="">Choose a patient...</option>
                {pets.map(pet => (
                  <option key={pet.id} value={pet.id}>{pet.name}</option>
                ))}
              </select>
            </div>

            {/* Reason */}
            <div className="space-y-2">
              <Label className="text-sm font-medium text-[#1A202C]">Reason for Visit</Label>
              <Input
                placeholder="e.g., Dental Cleaning"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="h-12 bg-[#F3F7FB] border-[#D6E3F0] rounded-xl text-[#1A202C]"
                required
              />
            </div>

            {/* Date */}
            <div className="space-y-2">
              <Label className="text-sm font-medium text-[#1A202C]">Appointment Date</Label>
              <div className="relative">
                <Input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="h-12 bg-[#F3F7FB] border-[#D6E3F0] rounded-xl text-[#1A202C]"
                  required
                />
                <Calendar className="absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 text-[#5A6B7A] pointer-events-none" />
              </div>
            </div>

            {/* Time */}
            <div className="space-y-2">
              <Label className="text-sm font-medium text-[#1A202C]">Preferred Time</Label>
              <div className="relative">
                <Input
                  type="time"
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                  className="h-12 bg-[#F3F7FB] border-[#D6E3F0] rounded-xl text-[#1A202C]"
                  required
                />
                <Clock className="absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 text-[#5A6B7A] pointer-events-none" />
              </div>
            </div>
          </div>

          {/* Notes */}
          <div className="space-y-2 mt-6">
            <Label className="text-sm font-medium text-[#1A202C]">Clinical Notes & Symptoms</Label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Describe any symptoms or specific requests for the veterinarian..."
              className="w-full h-32 bg-[#F3F7FB] border border-[#D6E3F0] rounded-xl p-3 text-[#1A202C] placeholder:text-[#5A6B7A]/50 focus:border-[#2B6CB0] focus:ring-[#2B6CB0] resize-none"
            />
          </div>

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-3 mt-6 pt-6 border-t border-[#D6E3F0]">
            <Button
              type="button"
              variant="outline"
              onClick={() => onNavigate('schedule')}
              className="h-12 px-6 rounded-xl border-[#D6E3F0] text-[#5A6B7A] hover:bg-[#F3F7FB]"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting}
              className="h-12 px-8 bg-[#2B6CB0] hover:bg-[#1e4e8b] text-white rounded-xl"
            >
              {isSubmitting ? 'Saving...' : 'Save Appointment'}
            </Button>
          </div>
        </div>
      </form>

      {/* Info Cards */}
      <div className="info-cards grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="info-card bg-white rounded-[14px] p-5 shadow-[0_4px_12px_rgba(30,60,90,0.06)]">
          <div className="w-10 h-10 bg-[#EAF2FF] rounded-xl flex items-center justify-center mb-3">
            <Shield className="w-5 h-5 text-[#2B6CB0]" />
          </div>
          <h4 className="font-semibold text-[#1A202C] mb-1">Clinical Standard</h4>
          <p className="text-sm text-[#5A6B7A]">All appointments follow AAHA accredited protocols.</p>
        </div>
        <div className="info-card bg-white rounded-[14px] p-5 shadow-[0_4px_12px_rgba(30,60,90,0.06)]">
          <div className="w-10 h-10 bg-[#EAF2FF] rounded-xl flex items-center justify-center mb-3">
            <RefreshCw className="w-5 h-5 text-[#2B6CB0]" />
          </div>
          <h4 className="font-semibold text-[#1A202C] mb-1">24h Rescheduling</h4>
          <p className="text-sm text-[#5A6B7A]">Changes can be made up to 24 hours before.</p>
        </div>
        <div className="info-card bg-white rounded-[14px] p-5 shadow-[0_4px_12px_rgba(30,60,90,0.06)]">
          <div className="w-10 h-10 bg-[#EAF2FF] rounded-xl flex items-center justify-center mb-3">
            <FileText className="w-5 h-5 text-[#2B6CB0]" />
          </div>
          <h4 className="font-semibold text-[#1A202C] mb-1">Auto-Sync</h4>
          <p className="text-sm text-[#5A6B7A]">Appointments sync with your calendar automatically.</p>
        </div>
      </div>
    </div>
  );
}
