import React, { useEffect, useState } from 'react';
import { Clock, Instagram, Mail, MapPin, Phone, Star } from 'lucide-react';
import { api } from '../../lib/api';
import { INSTAGRAM_HANDLE, INSTAGRAM_URL } from '../../components/BrandUI';

export default function ContactPage() {
  const [site, setSite] = useState<any>(null);
  const [name, setName] = useState('');
  const [section, setSection] = useState('general');
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [sent, setSent] = useState(false);

  useEffect(() => {
    api.get('/api/public/site').then(setSite).catch(() => undefined);
  }, []);

  const profile = site?.businessProfile || {};
  const hours = profile.opening_hours || {};
  const instagramUrl = profile.socials?.instagram || INSTAGRAM_URL;

  const submitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.post('/api/public/feedback', { customerName: name, businessSection: section, rating, comment });
    setSent(true);
    setName('');
    setComment('');
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 grid gap-8 lg:grid-cols-2">
      <div className="space-y-6">
        <div>
          <div className="text-xs uppercase tracking-[0.2em] text-gold-400 font-semibold">Contact & Location</div>
          <h1 className="mt-1 font-display text-4xl font-bold text-cream-50">Visit Taste of Rebellion&apos;s</h1>
        </div>

        <div className="surface-card p-6 space-y-4 text-sm text-cream-200">
          <div className="flex items-start gap-3">
            <MapPin className="h-5 w-5 text-gold-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-cream-50">Address</div>
              <div className="text-cream-200">{profile.address}</div>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <Phone className="h-5 w-5 text-gold-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-cream-50">Phone</div>
              <div className="text-cream-200">{profile.phone}</div>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <Mail className="h-5 w-5 text-gold-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-cream-50">Email</div>
              <div className="text-cream-200">{profile.email}</div>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <Instagram className="h-5 w-5 text-gold-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-cream-50">Instagram</div>
              <a href={instagramUrl} target="_blank" rel="noreferrer" className="text-gold-400 font-semibold hover:underline">
                Rebellions Sports Arena ({INSTAGRAM_HANDLE})
              </a>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <Clock className="h-5 w-5 text-gold-400 shrink-0 mt-0.5" />
            <div className="w-full">
              <div className="font-semibold text-cream-50 mb-1.5">Opening Hours</div>
              <div className="grid grid-cols-2 gap-1 text-xs text-cream-200">
                {Object.entries(hours).map(([day, val]) => (
                  <div key={day} className="capitalize">
                    <strong>{day}:</strong> {String(val)}
                  </div>
                ))}
              </div>
            </div>
          </div>
          {profile.socials?.google_maps_url && (
            <a
              href={profile.socials.google_maps_url}
              target="_blank"
              rel="noreferrer"
              className="btn-outline-gold text-xs"
            >
              Open in Google Maps
            </a>
          )}
        </div>
      </div>

      <form onSubmit={submitFeedback} className="surface-card-gold p-6 space-y-4 h-fit">
        <h2 className="font-display text-2xl font-bold text-cream-50 flex items-center gap-2">
          <Star className="h-5 w-5 text-gold-400" /> Leave Feedback or Review
        </h2>
        {sent && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-200">
            Thank you! Your feedback has been recorded.
          </div>
        )}
        <input
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Your Name *"
          className="input-dark"
        />
        <div className="grid grid-cols-2 gap-3">
          <select value={section} onChange={(e) => setSection(e.target.value)} className="input-dark">
            <option value="general">General Experience</option>
            <option value="cafe">Cafe</option>
            <option value="turf">Turf</option>
            <option value="rc">RC Racing</option>
            <option value="events">Events</option>
          </select>
          <select value={rating} onChange={(e) => setRating(Number(e.target.value))} className="input-dark">
            <option value={5}>5 Stars — Excellent</option>
            <option value={4}>4 Stars — Great</option>
            <option value={3}>3 Stars — Good</option>
            <option value={2}>2 Stars — Fair</option>
            <option value={1}>1 Star — Needs Work</option>
          </select>
        </div>
        <textarea
          required
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Share your experience..."
          className="input-dark"
          rows={4}
        />
        <button type="submit" className="btn-gold w-full">
          Submit Review
        </button>
      </form>
    </div>
  );
}
