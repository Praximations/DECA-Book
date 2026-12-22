// `npm run studio`: the Canva-style editor for one person on their own computer.  ->  http://localhost:4321
// No sign-in and nothing is sent anywhere. The same editor runs for the whole team with `npm run live`.
// The server itself is scripts/studio-server.mjs.
import { startStudio } from './studio-server.mjs';

const port = +process.env.PORT || 4321;
try {
  const studio = await startStudio({ port, host: '127.0.0.1' });
  console.log(`\n  DECA Book Studio  →  http://localhost:${studio.port}\n  Watching src/ and book.config.json. Press Ctrl+C to stop.\n`);
} catch (e) {
  console.error(e.code === 'EADDRINUSE' ? `\n  Port ${port} is already in use. Is the studio (or the live workspace) already running?\n` : e);
  process.exit(1);
}
