import React from 'react';
import { motion } from 'framer-motion';
import { ShieldCheck, ChevronRight } from 'lucide-react';
import { PRIVACY_EMAIL } from '@/lib/siteConfig';

export function Privacy() {
  return (
    <div className="min-h-screen pt-24 pb-12 px-4 sm:px-6 relative">
      <div className="absolute inset-0 bg-[url('https://images.unsplash.com/photo-1550745165-9bc0b252726f?auto=format&fit=crop&q=80')] bg-cover bg-center opacity-5" />
      
      <div className="max-w-4xl mx-auto relative z-10">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-center mb-12"
        >
          <div className="inline-flex items-center justify-center p-3 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 mb-4">
            <ShieldCheck className="w-8 h-8 text-cyan-400" />
          </div>
          <h1 className="font-orbitron text-4xl sm:text-5xl font-black text-white mb-4 uppercase tracking-wider">
            Privacy Policy
          </h1>
          <p className="text-muted-foreground max-w-2xl mx-auto text-lg">
            Last Updated: November 26, 2026. Your privacy and data security are our top priorities.
          </p>
        </motion.div>

        <div className="space-y-8 text-foreground/85">
          <Section title="1. Information We Collect">
            <p className="mb-4">We collect information to provide better services to our users. This includes:</p>
            <ul className="list-disc pl-5 space-y-2">
              <li><strong>Account Information:</strong> Username, email address, password (hashed), and optional profile details.</li>
              <li><strong>Gaming Data:</strong> In-game usernames, match statistics, tournament history, and uploaded clips.</li>
              <li><strong>Payout Information:</strong> Cash payouts are not available yet. If they launch, we will collect the banking or mobile-money details needed to pay you, and we will update this policy first. We do not store full card numbers.</li>
              <li><strong>Device & Usage Data:</strong> IP addresses, browser types, and interaction metrics to improve our platform and detect fraud.</li>
            </ul>
          </Section>

          <Section title="2. How We Use Your Information">
            <ul className="list-disc pl-5 space-y-2">
              <li>To create and manage your PulsePlay account.</li>
              <li>To organize tournaments, generate brackets, and process match disputes.</li>
              <li>To administer PulsePoints balances, entry fees and prizes (and payouts, if they launch).</li>
              <li>To communicate with you regarding updates, security alerts, and support messages.</li>
              <li>To enforce our Terms of Service and prevent cheating or fraudulent activity.</li>
            </ul>
          </Section>

          <Section title="3. Information Sharing">
            <p>
              We do not sell your personal data. We may share information with trusted third-party service providers (like Payment Processors or Hosting providers like Supabase) solely for the purpose of operating our platform. We may also disclose information if required by law or to protect the safety and rights of PulsePlay and our users.
            </p>
          </Section>

          <Section title="4. Data Security">
            <p>
              We implement industry-standard security measures, including encryption and Row Level Security (RLS) in our database, to protect your personal information against unauthorized access, alteration, disclosure, or destruction.
            </p>
          </Section>

          <Section title="5. Your Rights">
            <p>
              Depending on your jurisdiction, you may have the right to access, correct, or delete your personal data. You can manage your profile information directly in the PulsePlay app, or contact us to request full account deletion.
            </p>
          </Section>

          <Section title="6. Cookies">
            <p>
              PulsePlay stores a sign-in session token and your display preferences (such as theme) in your browser's local storage. We also use Vercel Web Analytics and Speed Insights to measure traffic and performance; these are designed not to use cookies or track you across sites. You can clear this data in your browser settings, but you will then be signed out and lose saved preferences.
            </p>
          </Section>

          <Section title="7. Contact Us">
            <p>
              If you have any questions or concerns about this Privacy Policy or our data practices, please contact us{PRIVACY_EMAIL ? <> at <a className="text-cyan-400 hover:underline" href={`mailto:${PRIVACY_EMAIL}`}>{PRIVACY_EMAIL}</a></> : <> through the support channel listed on our website</>}.
            </p>
          </Section>
        </div>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      className="p-6 sm:p-8 rounded-2xl bg-white/5 border border-border hover:border-cyan-500/30 transition-colors"
    >
      <h2 className="font-orbitron text-xl font-bold text-white mb-4 flex items-center gap-2">
        <ChevronRight className="w-5 h-5 text-cyan-400" />
        {title}
      </h2>
      <div className="text-muted-foreground leading-relaxed">
        {children}
      </div>
    </motion.section>
  );
}
