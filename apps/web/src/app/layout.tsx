import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLink, ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";
import { Nav } from "../components/nav";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "EvalGate", template: "%s | EvalGate" },
  description: "Deterministic replay and regression checks for multi-step AI agents."
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a className="skip-link" href="#content">Skip to content</a>
        <header className="site-header">
          <div className="container header-inner">
            <Link href="/" className="brand">
              <span className="brand-mark"><ShieldCheck size={19} aria-hidden="true" /></span>
              EvalGate
            </Link>
            <Nav />
            <a className="source-link" href="https://github.com/cristiancsc34/evalgate" target="_blank" rel="noreferrer">
              GitHub <ExternalLink size={14} aria-hidden="true" />
            </a>
          </div>
        </header>
        <main id="content" className="container">{children}</main>
        <footer className="container site-footer">
          <span>EvalGate, MIT license</span>
          <span>Recorded demo traces. No model or tool is called.</span>
        </footer>
      </body>
    </html>
  );
}
