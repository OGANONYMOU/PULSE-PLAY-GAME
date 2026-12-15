import { motion } from 'framer-motion';
import { formatDistanceToNow } from 'date-fns';
import { Clock, MessageSquare, User, TrendingUp, TrendingDown, ArrowUpRight, ArrowDownRight } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { INCIDENT_TYPE_CONFIG, SEVERITY_CONFIG, STATUS_CONFIG, type Incident } from './types';

export function MetricCard({
  label,
  value,
  change,
  icon: Icon,
  color,
  alert,
}: {
  label: string;
  value: string | number;
  change?: number;
  icon: React.ElementType;
  color: string;
  alert?: boolean;
}) {
  return (
    <Card className={cn("bg-card border-border", alert && "border-red-500/30")}>
      <CardContent className="p-4">
        <div className="flex items-center justify-between">
          <div className={cn("w-10 h-10 rounded-lg flex items-center justify-center", color)}>
            <Icon className="w-5 h-5" />
          </div>
          {change !== undefined && (
            <div className={cn(
              "flex items-center gap-1 text-xs",
              change > 0 ? "text-red-400" : "text-green-400"
            )}>
              {change > 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
              {Math.abs(change)}%
            </div>
          )}
        </div>
        <div className="mt-3">
          <p className="text-2xl font-bold text-white">{value}</p>
          <p className="text-xs text-muted-foreground">{label}</p>
        </div>
      </CardContent>
    </Card>
  );
}

export function IncidentCard({
  incident,
  onSelect,
}: {
  incident: Incident;
  onSelect: () => void;
}) {
  const typeConfig = INCIDENT_TYPE_CONFIG[incident.type] ?? INCIDENT_TYPE_CONFIG.system_health;
  const severityConfig = SEVERITY_CONFIG[incident.severity] ?? SEVERITY_CONFIG.medium;
  const statusConfig = STATUS_CONFIG[incident.status] ?? STATUS_CONFIG.new;
  const TypeIcon = typeConfig.icon;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      onClick={onSelect}
      className={cn(
        "group relative p-4 rounded-xl border cursor-pointer transition-all",
        "hover:border-border hover:bg-muted",
        incident.severity === 'critical' && "border-red-500/30 bg-red-500/5",
        incident.severity === 'high' && "border-orange-500/30 bg-orange-500/5",
        incident.status === 'resolved' && "opacity-60"
      )}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className={cn("w-10 h-10 rounded-lg flex items-center justify-center", typeConfig.color)}>
            <TypeIcon className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-medium text-foreground/85 line-clamp-1">{incident.title}</h2>
            <div className="flex items-center gap-2 text-xs text-muted-foreground mt-1">
              <Clock className="w-3 h-3" />
              {formatDistanceToNow(new Date(incident.createdAt), { addSuffix: true })}
              {incident.assignedTo && (
                <>
                  <span>•</span>
                  <User className="w-3 h-3" />
                  {incident.assignedTo}
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-col items-end gap-1">
          <Badge className={cn("border", severityConfig.color)}>
            {severityConfig.label}
          </Badge>
          <Badge className={cn("border text-[11px]", statusConfig.color)}>
            {statusConfig.label}
          </Badge>
        </div>
      </div>

      {/* Description */}
      <p className="text-sm text-muted-foreground mt-3 line-clamp-2">{incident.description}</p>

      {/* Metrics */}
      {incident.metrics.length > 0 && (
        <div className="flex gap-4 mt-3 pt-3 border-t border-border">
          {incident.metrics.map((metric, i) => (
            <div key={i} className="flex items-center gap-1.5">
              <span className="text-sm font-medium text-white">{metric.value}{metric.unit}</span>
              <span className="text-xs text-muted-foreground">{metric.label}</span>
              {metric.change !== undefined && metric.change !== 0 && (
                <span className={cn(
                  "text-xs flex items-center",
                  metric.change > 0 ? "text-red-400" : "text-green-400"
                )}>
                  {metric.change > 0 ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
                  {Math.abs(metric.change)}%
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Affected Entities */}
      <div className="flex flex-wrap gap-2 mt-3">
        {incident.affectedEntities.slice(0, 3).map((entity, i) => (
          <Badge key={i} variant="outline" className="text-[11px] border-border text-muted-foreground">
            {entity.type}: {entity.name}
          </Badge>
        ))}
        {incident.affectedEntities.length > 3 && (
          <Badge variant="outline" className="text-[11px] border-border text-muted-foreground">
            +{incident.affectedEntities.length - 3} more
          </Badge>
        )}
      </div>

      {/* Notes indicator */}
      {incident.notes.length > 0 && (
        <div className="absolute bottom-4 right-4">
          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            <MessageSquare className="w-3 h-3" />
            {incident.notes.length}
          </div>
        </div>
      )}
    </motion.div>
  );
}

