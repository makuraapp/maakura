import NextAuth from "next-auth"
import Credentials from "next-auth/providers/credentials"
import bcrypt from "bcryptjs"
import { getUserByEmail, getUserCount } from "@/features/users/queries/get-users"
import { getDefaultWorkspace, getWorkspaceMember } from "@/lib/rbac"

export const { handlers, signIn, signOut, auth } = NextAuth({
  providers: [
    Credentials({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      authorize: async (credentials) => {
        const email = (credentials?.email as string)?.toLowerCase().trim()
        const password = credentials?.password as string

        if (!email || !password) return null

        // 1. First check the database for registered users
        const dbUser = await getUserByEmail(email)
        if (dbUser) {
          const isValid = await bcrypt.compare(password, dbUser.passwordHash)
          if (isValid) {
            return {
              id: dbUser.id,
              name: dbUser.name,
              email: dbUser.email,
              role: dbUser.role,
            }
          }
          return null
        }

        // 2. Fallback for initial demo account if no users exist in database yet
        const totalUsers = await getUserCount()
        if (totalUsers === 0) {
          const fallbackEmail = process.env.AUTH_ADMIN_EMAIL || "admin@maakura.dev"
          const fallbackPass = process.env.AUTH_ADMIN_PASSWORD || "admin123"
          if (email === fallbackEmail && password === fallbackPass) {
            return {
              id: "initial-setup-admin",
              name: "Platform Admin",
              email: fallbackEmail,
              role: "admin",
            }
          }
        }

        return null
      },
    }),
  ],
  pages: {
    signIn: "/login",
  },
  session: {
    strategy: "jwt",
  },
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id
        // Resolve workspace role from the database
        const workspace = await getDefaultWorkspace()
        if (workspace && user.id) {
          if (workspace.ownerId === user.id) {
            token.role = "super_admin"
          } else {
            const membership = await getWorkspaceMember(workspace.id, user.id)
            token.role = membership?.role || "viewer"
          }
        } else {
          token.role = (user as any).role || "member"
        }
      }
      return token
    },
    session({ session, token }) {
      if (session.user && token.id) {
        session.user.id = token.id as string
        ;(session.user as any).role = token.role as string
      }
      return session
    },
  },
  trustHost: true,
  secret: process.env.AUTH_SECRET || "maakura-secret-key-32-chars-minimum-prod",
})
