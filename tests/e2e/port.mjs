/**
 * The local port the fixture server listens on.
 *
 * Set `KINGLET_E2E_PORT` to choose it. Otherwise a free port is asked from
 * the operating system once, when the test run starts, and handed to the
 * server and to every test worker through the environment. Two test runs on
 * the same PC therefore never share a port, or a server.
 */
import { execFileSync } from 'node:child_process';

export const PORT_VARIABLE = 'KINGLET_E2E_PORT';
const CHOSEN_HERE = 'KINGLET_E2E_PORT_CHOSEN_HERE';

const ASK_FOR_FREE_PORT = `
  const server = require('node:net').createServer();
  server.listen(0, '127.0.0.1', () => {
    process.stdout.write(String(server.address().port));
    server.close();
  });
`;

/**
 * Returns the port, and whether a person chose it (`explicit`). The first
 * call in a test run picks the port; later calls, in this process or in a
 * child process, read the same one back.
 */
export function resolvePort() {
  const given = process.env[PORT_VARIABLE];
  if (given !== undefined && given !== '') {
    const port = Number(given);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error(
        `${PORT_VARIABLE} must be a port number between 1 and 65535, but it is "${given}". Fix the variable, or unset it to have a free port picked.`,
      );
    }
    return { port, explicit: process.env[CHOSEN_HERE] !== '1' };
  }
  const port = Number(
    execFileSync(process.execPath, ['-e', ASK_FOR_FREE_PORT], {
      encoding: 'utf8',
    }),
  );
  process.env[PORT_VARIABLE] = String(port);
  process.env[CHOSEN_HERE] = '1';
  return { port, explicit: false };
}
