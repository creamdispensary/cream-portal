import path from "path";

/** Folder for the journal, alert log and backups' default home. Set DATA_DIR to put it somewhere safer. */
export const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), "data");
