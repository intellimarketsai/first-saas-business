import Link from "next/link";

type Section = { heading: string; paragraphs?: string[]; bullets?: string[] };

export function PublicPage({ eyebrow = "AI-BOS", title, intro, sections, updated }: {
  eyebrow?: string; title: string; intro: string; sections: Section[]; updated?: string;
}) {
  const supportEmail = process.env.NEXT_PUBLIC_SUPPORT_EMAIL;
  const supportPhone = process.env.NEXT_PUBLIC_SUPPORT_PHONE;
  const legalEntity = process.env.NEXT_PUBLIC_LEGAL_ENTITY;
  const address = process.env.NEXT_PUBLIC_BUSINESS_ADDRESS;
  return <main className="public-site">
    <header className="public-header">
      <Link className="public-brand" href="/">AI-BOS <span>Business OS</span></Link>
      <nav aria-label="Main navigation"><Link href="/pricing">Pricing</Link><Link href="/about">About</Link><Link href="/contact">Contact</Link><Link className="public-login" href="/login">Sign in</Link><Link className="public-get-started" href="/signup">Get started</Link></nav>
    </header>
    <article className="public-content">
      <div className="public-eyebrow">{eyebrow}</div><h1>{title}</h1><p className="public-intro">{intro}</p>
      {updated && <p className="public-updated">Last updated: {updated}</p>}
      {sections.map((section) => <section className="public-section" key={section.heading}>
        <h2>{section.heading}</h2>{section.paragraphs?.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
        {section.bullets && <ul>{section.bullets.map((item) => <li key={item}>{item}</li>)}</ul>}
      </section>)}
      <aside className="public-contact-panel"><h2>Operator and support details</h2>
        <p><strong>Operating entity:</strong> {legalEntity || "To be published before commercial launch."}</p>
        <p><strong>Business address:</strong> {address || "To be published before commercial launch."}</p>
        <p><strong>Support email:</strong> {supportEmail || "To be configured before commercial launch."}</p>
        {supportPhone && <p><strong>Support phone:</strong> {supportPhone}</p>}
      </aside>
    </article>
    <footer className="public-footer"><span>© {new Date().getFullYear()} AI-BOS</span><nav aria-label="Legal and company links">
      <Link href="/pricing">Pricing</Link><Link href="/about">About Us</Link><Link href="/contact">Contact Us</Link><Link href="/privacy-policy">Privacy</Link><Link href="/terms-and-conditions">Terms</Link><Link href="/refund-cancellation-policy">Refunds & cancellation</Link>
    </nav></footer>
  </main>;
}
