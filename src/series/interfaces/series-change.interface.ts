import type { Warning } from '../../sessions/interfaces/warning.interface';
import type { SeriesView } from './series-view.interface';

export interface SeriesChange {
  series: SeriesView;
  updated: number;
  cancelled: number;
  generated: number;
  warnings: Warning[];
}
