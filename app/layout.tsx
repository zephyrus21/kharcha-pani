import type { Metadata, Viewport } from "next";
import { Anek_Latin } from "next/font/google";
import { cookies } from "next/headers";
import { Backdrop } from "@/components/backdrop";
import { parseTheme, THEME_COOKIE } from "@/lib/theme";
import "./globals.css";

// Downloaded at build time and served by the app itself. latin-ext holds the rupee sign.
const anek = Anek_Latin({ subsets: ["latin", "latin-ext"], axes: ["wdth"], variable: "--font-anek" });

const LIGHT = "#eef7f6";
const DARK = "#000000";

export const metadata: Metadata = {
  title: "Kharcha Pani",
  description: "Shared and personal expense tracker",
};

async function currentTheme() {
  return parseTheme((await cookies()).get(THEME_COOKIE)?.value);
}

export async function generateViewport(): Promise<Viewport> {
  const theme = await currentTheme();
  return {
    viewportFit: "cover",
    // The keyboard shrinks the page, so a sheet and its Save button stay above it where browsers support this.
    interactiveWidget: "resizes-content",
    themeColor:
      theme === "auto"
        ? [
            { media: "(prefers-color-scheme: light)", color: LIGHT },
            { media: "(prefers-color-scheme: dark)", color: DARK },
          ]
        : theme === "dark"
          ? DARK
          : LIGHT,
  };
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" data-theme={await currentTheme()} className={anek.variable}>
      <body>
        <Backdrop />
        {children}
      </body>
    </html>
  );
}
