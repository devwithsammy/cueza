/** Usage: npm run make-admin -- <username-or-email> */
import mongoose from 'mongoose';
import { config } from '../config';
import { User } from '../models/user';

async function main() {
  const who = process.argv[2]?.toLowerCase();
  if (!who) throw new Error('Usage: npm run make-admin -- <username-or-email>');
  await mongoose.connect(config.mongoUri);
  const user = await User.findOneAndUpdate(
    who.includes('@') ? { email: who } : { usernameLower: who },
    { $set: { role: 'admin' } },
    { returnDocument: 'after' },
  );
  if (!user) throw new Error(`No user ${who}`);
  console.log(
    `${user.username} is now an admin. They need to sign in again for it to take effect.`,
  );
  await mongoose.disconnect();
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
