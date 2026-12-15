import { motion } from 'framer-motion';

interface StatCardProps {
  value: string;
  label: string;
  delay?: number;
}

export function StatCard({ value, label, delay = 0 }: StatCardProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay, ease: [0.2, 0.8, 0.2, 1] }}
      className="gaming-card p-6 text-center"
    >
      <div className="text-3xl md:text-4xl font-semibold tracking-tight tabular-nums mb-1">{value}</div>
      <p className="text-muted-foreground text-sm">{label}</p>
    </motion.div>
  );
}
