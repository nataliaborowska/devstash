import NextAuth from "next-auth";
import GitHub from "next-auth/providers/github";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { EmailNotVerifiedError } from "@/lib/auth-errors";
import { isEmailVerificationEnabled } from "@/lib/feature-flags";
import { prisma } from "@/lib/prisma";
import authConfig from "@/auth.config";

interface TokenUserState {
  passwordChangedAt: number | null;
  isPro: boolean;
}

/** The user's password-change time (JWT-friendly) and Pro status, or `undefined` if the user no longer exists. */
async function getTokenUserState(userId: string): Promise<TokenUserState | undefined> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { passwordChangedAt: true, isPro: true },
  });
  if (!user) return undefined;
  return { passwordChangedAt: user.passwordChangedAt?.getTime() ?? null, isPro: user.isPro };
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: PrismaAdapter(prisma),
  session: { strategy: "jwt" },
  ...authConfig,
  callbacks: {
    ...authConfig.callbacks,
    // JWTs can't be revoked, so each token records the password-change time it was issued under and
    // is rejected once that changes — a password reset or change signs out every other session.
    // The same read refreshes `isPro`, so a subscription change shows up without signing out.
    async jwt({ token, user }) {
      if (user?.id) {
        const state = await getTokenUserState(user.id);
        token.id = user.id;
        token.passwordChangedAt = state?.passwordChangedAt ?? null;
        token.isPro = state?.isPro ?? false;
        return token;
      }
      if (typeof token.id !== "string") return token;

      const state = await getTokenUserState(token.id);
      if (!state || state.passwordChangedAt !== (token.passwordChangedAt ?? null)) {
        return null;
      }
      token.isPro = state.isPro;
      return token;
    },
  },
  providers: [
    GitHub,
    Credentials({
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        const email = credentials?.email;
        const password = credentials?.password;
        if (typeof email !== "string" || typeof password !== "string") {
          return null;
        }

        const user = await prisma.user.findUnique({
          where: { email: email.trim().toLowerCase() },
        });
        if (!user?.password) return null;

        const isValid = await bcrypt.compare(password, user.password);
        if (!isValid) return null;
        if (isEmailVerificationEnabled() && !user.emailVerified) throw new EmailNotVerifiedError();

        return { id: user.id, name: user.name, email: user.email, image: user.image };
      },
    }),
  ],
});
