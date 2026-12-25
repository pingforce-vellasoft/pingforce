import { execFileSync } from 'node:child_process';

const DATABASE = 'pingforce-qa-qa-postgres-1';

/** Only the disposable Docker stack may be changed behind the API's back. */
export const canEditDatabase = process.env.QA_OUTAGE_TESTS === 'true';

/** Makes the unused one-time codes of a synthetic account old. */
export function expireCodes(email: string): void {
  if (!/^[a-z0-9-]+@qa\.pingforce\.test$/.test(email))
    throw new Error('Only synthetic QA accounts');
  const sql = `UPDATE otp_codes SET "expiresAt" = "createdAt" WHERE "usedAt" IS NULL AND "userId" IN (SELECT id FROM users WHERE email = '${email}')`;
  const result = execFileSync(
    'docker',
    [
      'exec',
      DATABASE,
      'sh',
      '-c',
      'PGPASSWORD="$POSTGRES_PASS" psql -h 127.0.0.1 -U pingforce_qa -d pingforce_qa -v ON_ERROR_STOP=1 -c "$1"',
      'sh',
      sql,
    ],
    { encoding: 'utf8', timeout: 30_000 },
  );
  if (!/UPDATE [1-9]/.test(result))
    throw new Error(`No code to expire: ${result}`);
}
