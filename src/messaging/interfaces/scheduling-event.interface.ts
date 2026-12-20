export type SchedulingEvent =
  | 'scheduling.activity.created'
  | 'scheduling.activity.updated'
  | 'scheduling.activity.archived'
  | 'scheduling.activity.reactivated'
  | 'scheduling.series.created'
  | 'scheduling.series.changed'
  | 'scheduling.series.ended'
  | 'scheduling.session.scheduled'
  | 'scheduling.session.changed'
  | 'scheduling.session.cancelled'
  | 'scheduling.booking.made'
  | 'scheduling.booking.cancelled';
