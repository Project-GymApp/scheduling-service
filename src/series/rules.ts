import { ApiError } from '../common/errors/api-error';
import type { RuleDto } from './dto/rule.dto';
import type { Series } from './entities/series.entity';
import type { Rule } from './interfaces/recurrence.interface';

/** A rule from the request: each kind's own fields present, `400` naming the first missing one. */
export function ruleOf(dto: RuleDto): Rule {
  if (dto.kind === 'WEEKLY') {
    if (!dto.weekdays?.length) throw ApiError.badRequest(['rule.weekdays']);
    return { kind: 'WEEKLY', interval: dto.interval, weekdays: [...dto.weekdays].sort((a, b) => a - b) };
  }
  if (dto.kind === 'MONTHLY_DAY') {
    if (dto.monthDay === undefined) throw ApiError.badRequest(['rule.monthDay']);
    return { kind: 'MONTHLY_DAY', interval: dto.interval, monthDay: dto.monthDay };
  }
  if (dto.ordinal === undefined) throw ApiError.badRequest(['rule.ordinal']);
  if (dto.weekday === undefined) throw ApiError.badRequest(['rule.weekday']);
  return { kind: 'MONTHLY_WEEKDAY', interval: dto.interval, ordinal: dto.ordinal, weekday: dto.weekday };
}

/** The rule columns of a row, as `series_rule` ties them to its kind. */
export function ruleColumns(rule: Rule): Pick<Series, 'ruleKind' | 'interval' | 'weekdays' | 'monthDay' | 'monthOrdinal' | 'monthWeekday'> {
  return {
    ruleKind: rule.kind,
    interval: rule.interval,
    weekdays: rule.kind === 'WEEKLY' ? [...rule.weekdays] : null,
    monthDay: rule.kind === 'MONTHLY_DAY' ? rule.monthDay : null,
    monthOrdinal: rule.kind === 'MONTHLY_WEEKDAY' ? rule.ordinal : null,
    monthWeekday: rule.kind === 'MONTHLY_WEEKDAY' ? rule.weekday : null,
  };
}

/** A row's rule. */
export function ruleFrom(s: Series): Rule {
  if (s.ruleKind === 'WEEKLY') return { kind: 'WEEKLY', interval: s.interval, weekdays: s.weekdays ?? [] };
  if (s.ruleKind === 'MONTHLY_DAY') return { kind: 'MONTHLY_DAY', interval: s.interval, monthDay: s.monthDay! };
  return { kind: 'MONTHLY_WEEKDAY', interval: s.interval, ordinal: s.monthOrdinal!, weekday: s.monthWeekday! };
}
