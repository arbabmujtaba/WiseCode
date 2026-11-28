// Creates an admin (exam host) account, or resets the password of an existing one.
//
// Usage:
//   npm run exam:create-admin -- --email host@college.edu --name "Exam Host"
// The password is read from ADMIN_PASSWORD, or asked for interactively (not echoed).
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const readline = require('readline');
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const validator = require('validator');
const User = require('../src/models/User');

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 ? process.argv[i + 1] : undefined;
};

const askHidden = (question) =>
  new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => rl.output.write(s.includes(question) ? s : '');
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
  });

(async () => {
  const email = String(arg('email') || '').trim().toLowerCase();
  const [firstName, ...rest] = String(arg('name') || 'Exam Host').trim().split(/\s+/);
  if (!validator.isEmail(email)) {
    console.error('Usage: npm run exam:create-admin -- --email <email> [--name "First Last"]');
    process.exit(2);
  }
  const password = process.env.ADMIN_PASSWORD || (await askHidden('Password: '));
  if (!validator.isStrongPassword(password)) {
    console.error('Password needs 8+ characters with upper and lower case letters, a number and a symbol.');
    process.exit(2);
  }

  try {
    await mongoose.connect(process.env.DB_CONNECT_STRING, { serverSelectionTimeoutMS: 15000 });
    const hash = await bcrypt.hash(password, 10);
    const lastName = rest.join(' ');
    const fields = {
      firstName: firstName.padEnd(3, '.').slice(0, 20),
      ...(lastName.length >= 3 ? { lastName: lastName.slice(0, 20) } : {}),
      role: 'admin',
      password: hash,
    };
    const existing = await User.findOne({ emailId: email });
    if (existing) {
      existing.set(fields);
      await existing.save();
      console.log(`Updated admin ${email}`);
    } else {
      await User.create({ ...fields, emailId: email });
      console.log(`Created admin ${email}`);
    }
  } catch (err) {
    console.error('Failed:', err.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
})();
