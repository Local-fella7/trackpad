import Database from 'better-sqlite3'
import { randomBytes, scrypt as scryptCallback } from 'node:crypto'
import { existsSync } from 'node:fs'
import path from 'node:path'
import readline from 'node:readline/promises'
import { stdin as input, stdout as output } from 'node:process'
import { promisify } from 'node:util'

const scrypt = promisify(scryptCallback)

async function hashSecret(secret) {
  const salt = randomBytes(16)
  const hash = await scrypt(secret.normalize('NFKC'), salt, 64)
  return `${salt.toString('hex')}:${hash.toString('hex')}`
}

function createRecoveryKey() {
  return randomBytes(12).toString('base64url').toUpperCase().match(/.{1,4}/g)?.join('-') ?? ''
}

function parseArgs(argv) {
  const args = {}
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]
    if (token === '--db' && argv[i + 1]) args.db = argv[++i]
    else if (token === '--username' && argv[i + 1]) args.username = argv[++i]
    else if (token === '--password' && argv[i + 1]) args.password = argv[++i]
  }
  return args
}

function locateDatabase(explicitPath) {
  if (explicitPath) return path.resolve(explicitPath)
  const appData = process.env.APPDATA || ''
  const candidates = [
    path.join(appData, 'Trackpad', 'data', 'records.db'),
    path.join(appData, 'trackpad', 'data', 'records.db'),
  ]
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) return candidate
  }
  return candidates[0]
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const dbPath = locateDatabase(args.db)

  if (!existsSync(dbPath)) {
    console.error(`Database not found at: ${dbPath}`)
    console.error('Pass --db <path-to-records.db> if your database is stored elsewhere.')
    process.exit(1)
  }

  const db = new Database(dbPath)
  try {
    const users = db.prepare('SELECT id, username, display_name FROM users ORDER BY id').all()
    if (!users.length) {
      console.error('No users found in the database. Open Trackpad to run initial setup.')
      process.exit(1)
    }

    console.log(`Database: ${dbPath}`)
    console.log('Existing user(s):')
    for (const u of users) {
      console.log(`  - ${u.username} (${u.display_name})`)
    }

    const rl = !args.username || !args.password ? readline.createInterface({ input, output }) : null
    try {
      let targetUsername = args.username?.trim()
      if (!targetUsername) {
        if (users.length === 1) {
          targetUsername = users[0].username
          console.log(`Selected user: ${targetUsername}`)
        } else {
          targetUsername = (await rl.question('Username to reset: ')).trim()
        }
      }

      const user = db
        .prepare('SELECT id, username, display_name FROM users WHERE username = ? COLLATE NOCASE')
        .get(targetUsername)
      if (!user) {
        console.error(`User "${targetUsername}" not found.`)
        process.exit(1)
      }

      let newPassword = args.password
      if (!newPassword) {
        newPassword = await rl.question('Enter new password (min 6 characters): ')
      }
      if (!newPassword || newPassword.length < 6) {
        console.error('Password must be at least 6 characters long.')
        process.exit(1)
      }

      const recoveryKey = createRecoveryKey()
      const [passwordHash, recoveryHash] = await Promise.all([
        hashSecret(newPassword),
        hashSecret(recoveryKey),
      ])

      db.prepare("UPDATE users SET password_hash = ?, recovery_hash = ?, updated_at = datetime('now') WHERE id = ?").run(
        passwordHash,
        recoveryHash,
        user.id,
      )

      console.log('\nPassword reset complete!')
      console.log(`Username:         ${user.username}`)
      console.log(`New Recovery Key: ${recoveryKey}`)
      console.log('Save this recovery key in a safe place.')
    } finally {
      rl?.close()
    }
  } finally {
    db.close()
  }
}

main().catch((err) => {
  console.error('Failed to reset password:', err instanceof Error ? err.message : err)
  process.exit(1)
})
