import { parseMigrations } from '../migrate';

// Every NNNN_name.sql file in this folder, bundled as text at build time.
const files = import.meta.glob<string>('./*.sql', { query: '?raw', import: 'default', eager: true });

export const MIGRATIONS = parseMigrations(files);
