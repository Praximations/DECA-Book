// DECA Book Studio, for one person on this computer.   npm run studio  ->  http://localhost:4321
// For the shared workspace the whole team can open, use `npm run live` instead.
import { startStudio } from './studio-server.mjs';

const port = +process.env.PORT || 4321;
try {
  await startStudio({ port, host: '127.0.0.1' });
  console.log(`\n  DECA Book Studio  →  http://localhost:${port}\n  Watching src/ and book.config.json. Press Ctrl+C to stop.\n`);
} catch (e) {
  console.error(e.code === 'EADDRINUSE' ? `\n  Port ${port} is already in use. Is the Studio or the live workspace already running?\n` : e);
  process.exit(1);
}
