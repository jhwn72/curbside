/**
 * True on the Vercel demo, where several servers run at once and don't share a database.
 * src/vercel.ts sets CURBSIDE_SRC_DIR. VERCEL is only there if the project exposes system variables.
 */
export const severalServers = () => Boolean(process.env.VERCEL || process.env.CURBSIDE_SRC_DIR);
