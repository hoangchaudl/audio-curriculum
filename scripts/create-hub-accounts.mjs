// Gives every active Audio Hub member a verified account with one shared starting password,
// so nobody needs a verification email. Without --apply it only prints what it would do.
//
//   npm i --no-save firebase-admin
//   GOOGLE_APPLICATION_CREDENTIALS=<service-account.json> HUB_PASSWORD=<password> \
//     node scripts/create-hub-accounts.mjs [--apply] [--reset=a@x.com,b@x.com]
//
// --reset also overwrites the password of those members' working accounts.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// A working account keeps its password. An unverified one is reset: we can't know who registered it.
export const action = (user, forced = false) => {
  if (!user) return 'create';
  if (user.disabled) return 'skip';
  return !forced && user.emailVerified && user.providerData.some((p) => p.providerId === 'password') ? 'skip' : 'reset';
};

async function main() {
  const password = process.env.HUB_PASSWORD ?? '';
  if (password.length < 8) throw new Error('Set HUB_PASSWORD (at least 8 characters).');
  const apply = process.argv.includes('--apply');
  const config = JSON.parse(readFileSync(new URL('../firebase-applet-config.json', import.meta.url), 'utf8'));
  const projectId = process.env.GCLOUD_PROJECT ?? config.projectId;

  const { initializeApp } = await import('firebase-admin/app');
  const { getAuth } = await import('firebase-admin/auth');
  const { getFirestore } = await import('firebase-admin/firestore');
  const app = initializeApp({ projectId });
  const auth = getAuth(app);
  const members = await getFirestore(app, config.firestoreDatabaseId)
    .collection('operationsMembers').where('active', '==', true).get();

  const forced = process.argv.find((a) => a.startsWith('--reset='))?.slice(8).toLowerCase().split(',') ?? [];
  const unknown = forced.filter((email) => !members.docs.some((d) => d.id === email));
  if (unknown.length) throw new Error(`--reset: not an active member: ${unknown.join(', ')}`);

  console.log(`${projectId}: ${members.size} active members${apply ? '' : ' (dry run, nothing is written)'}`);
  for (const doc of members.docs) {
    const email = doc.id;
    const user = await auth.getUserByEmail(email).catch((e) => {
      if (e.code === 'auth/user-not-found') return null;
      throw e;
    });
    const todo = action(user, forced.includes(email));
    console.log(`${todo.padEnd(6)} ${email}${user?.disabled ? ' (disabled account)' : ''}`);
    if (!apply || todo === 'skip') continue;
    const account = { password, emailVerified: true };
    if (todo === 'create') await auth.createUser({ email, displayName: doc.get('name') || undefined, ...account });
    else await auth.updateUser(user.uid, account);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
