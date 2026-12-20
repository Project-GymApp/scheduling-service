export interface ActivityView {
  activityId: string;
  name: string;
  description: string | null;
  kind: 'FREE' | 'INCLUDED';
  status: 'ACTIVE' | 'ARCHIVED';
  version: number;
  createdAt: string;
  updatedAt: string;
}
