import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { checkLogin, liveToken } from "./lib/accounts.ts";

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [
    Credentials({
      credentials: { phone: {}, password: {} },
      authorize: (credentials) => checkLogin(credentials.phone, credentials.password),
    }),
  ],
  session: { strategy: "jwt" },
  pages: { signIn: "/login" },
  callbacks: {
    jwt: ({ token, user }) => liveToken(token, user?.id),
    session({ session, token }) {
      if (session.user && token.sub) session.user.id = token.sub;
      return session;
    },
  },
});
