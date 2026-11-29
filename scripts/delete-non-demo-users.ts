import { config } from "dotenv"

config({ path: ".env" })
config({ path: ".env.local", override: true })

import { execSync } from "node:child_process"
import { PrismaClient } from "../src/generated/prisma/client"
import { PrismaPg } from "@prisma/adapter-pg"

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! })
const prisma = new PrismaClient({ adapter })

const DEMO_EMAIL = "demo@devstash.io"

// Dry run by default; pass --confirm to delete other users, reset the demo user's content, and re-seed it.
const confirmed = process.argv.includes("--confirm")

async function listUsersToDelete() {
  const users = await prisma.user.findMany({
    where: { email: { not: DEMO_EMAIL } },
    select: {
      id: true,
      email: true,
      _count: { select: { items: true, collections: true, tags: true, itemTypes: true } },
    },
    orderBy: { email: "asc" },
  })

  if (users.length === 0) {
    console.log(`No other users to delete — only ${DEMO_EMAIL} exists.`)
    return
  }

  console.log(`── Users to delete (${users.length}) ──`)
  users.forEach(({ email, _count }) =>
    console.log(
      `  ${email.padEnd(36)} items: ${_count.items}, collections: ${_count.collections}, tags: ${_count.tags}, custom types: ${_count.itemTypes}`
    )
  )
}

async function deleteOtherUsers() {
  // Items, collections, tags, custom item types, accounts and sessions cascade on user delete.
  const [tokens, deleted] = await prisma.$transaction([
    prisma.verificationToken.deleteMany({ where: { identifier: { not: DEMO_EMAIL } } }),
    prisma.user.deleteMany({ where: { email: { not: DEMO_EMAIL } } }),
  ])
  console.log(`✓ Deleted ${deleted.count} users and their content, plus ${tokens.count} verification tokens.`)
}

// Clears the demo user's items, collections, and tags so the seed recreates them from scratch.
async function resetDemoContent() {
  const demo = await prisma.user.findUnique({ where: { email: DEMO_EMAIL }, select: { id: true } })
  if (!demo) {
    console.log(`${DEMO_EMAIL} not found — the seed will create it.`)
    return
  }

  const [items, collections, tags] = await prisma.$transaction([
    prisma.item.deleteMany({ where: { userId: demo.id } }),
    prisma.collection.deleteMany({ where: { userId: demo.id } }),
    prisma.tag.deleteMany({ where: { userId: demo.id } }),
  ])
  console.log(
    `✓ Cleared demo content: ${items.count} items, ${collections.count} collections, ${tags.count} tags.`
  )
}

async function printDemoSummary() {
  const demo = await prisma.user.findUnique({
    where: { email: DEMO_EMAIL },
    select: { _count: { select: { items: true, collections: true } } },
  })
  if (demo) {
    console.log(`\n${DEMO_EMAIL}: ${demo._count.items} items, ${demo._count.collections} collections.`)
  }
}

async function main() {
  const dbHost = new URL(process.env.DATABASE_URL!).host
  console.log(`Database: ${dbHost}\n`)

  await listUsersToDelete()

  if (!confirmed) {
    console.log("\nDry run — nothing changed. Re-run with --confirm to delete users and re-seed the demo user.")
    return
  }

  console.log()
  await deleteOtherUsers()
  await resetDemoContent()

  console.log("\nRe-seeding demo user...")
  execSync("npx prisma db seed", { stdio: "inherit" })

  await printDemoSummary()
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
