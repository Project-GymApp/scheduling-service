/** An opaque page cursor as encodeCursor writes it. */
export const CURSOR = /^[A-Za-z0-9_-]{1,300}$/;
/** A calendar date, `YYYY-MM-DD`. */
export const LOCAL_DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
/** A wall-clock time to the minute, `HH:MM`. */
export const LOCAL_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
