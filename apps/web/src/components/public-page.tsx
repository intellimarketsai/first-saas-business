import Link from "next/link";
import type { ReactNode } from "react";

type Section = { heading: string; paragraphs?: string[]; bullets?: string[] };
type Action = { label: string; href: string; primary?: boolean };

export function PublicPage({ eyebrow = "KINBU BY TRADIANTQ", title, intro, sections, updated, actions, children }: {
  eyebrow?: string; title: string; intro: string; sections: Section[]; updated?: string; actions?: Action[]; children?: ReactNode;
}) {
  return <main className="public-site">
    <header className="public-header">
      <Link className="public-brand" href="/">Kinbu <span>Business OS by TradiantQ</span></Link>
      <nav aria-label="Main navigation"><Link href="/pricing">Pricing</Link><Link href="/about">About Us</Link><Link href="/contact">Contact Us</Link><Link className="public-login" href="/login">Sign in</Link><Link className="public-get-started" href="/signup">Get started</Link></nav>
    </header>
    <article className="public-content">
      <div className="public-eyebrow">{eyebrow}</div><h1>{title}</h1><p className="public-intro">{intro}</p>
      {updated && <p className="public-updated">Last updated: {updated}</p>}
      {actions?.length ? <div className="action-row">{actions.map((action) => <Link key={action.href} className={action.primary ? "public-get-started" : "public-login"} href={action.href}>{action.label}</Link>)}</div> : null}
      {sections.map((section) => <section className="public-section" key={section.heading}>
        <h2>{section.heading}</h2>{section.paragraphs?.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
        {section.bullets && <ul>{section.bullets.map((item) => <li key={item}>{item}</li>)}</ul>}
      </section>)}
      {children}
    </article>
    <footer className="public-footer"><span>© 2026 Kinbu by TradiantQ. All rights reserved.</span><nav aria-label="Legal and company links">
      <Link href="/pricing">Pricing</Link><Link href="/about">About Us</Link><Link href="/contact">Contact Us</Link><Link href="/privacy-policy">Privacy Policy</Link><Link href="/terms-and-conditions">Terms & Conditions</Link><Link href="/refund-cancellation-policy">Refund & Cancellation</Link>
    </nav></footer>
  </main>;
}
