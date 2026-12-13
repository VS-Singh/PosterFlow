/**
 * Max NEW posters per designer per day (in APP_TIMEZONE). Revisions don't count, and a
 * carousel counts as one post. Can be overridden with the DAILY_UPLOAD_LIMIT setting.
 */
export const POSTER_DAILY_LIMIT = Math.max(1, Number(process.env.DAILY_UPLOAD_LIMIT || 35));
