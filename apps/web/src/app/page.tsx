"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { NewYearPromoBanner } from "@/components/new-year-promo";

const items = [
  { id: "oil", name: "Cooking Oil 1L", price: 145, note: "Everyday essentials" },
  { id: "rice", name: "Basmati Rice 5kg", price: 520, note: "Premium grains" },
  { id: "atta", name: "Whole Wheat Atta", price: 265, note: "Staples" },
  { id: "biscuit", name: "Biscuits", price: 35, note: "Snacks" }
];
const moduleData = [
  { name: "POS Checkout", title: "A clear checkout, built for the counter", description: "Add products, apply discounts and record cash, UPI or split tender in one simple flow.", metrics: [["Items scanned", "04"], ["Cash tender", "₹500.00"], ["UPI tender", "₹465.00"], ["Receipt", "KIN-1048"]] },
  { name: "Inventory & Stock", title: "Know what needs attention", description: "Review stock on hand, reorder levels and stock-count differences before shelves run empty.", metrics: [["Basmati Rice 5kg", "8 units"], ["Reorder level", "12 units"], ["Stock status", "Low stock"], ["Suggested action", "Create PO"]] },
  { name: "Purchasing & GRNI", title: "Track orders through receiving", description: "Follow purchase orders, received quantities and supplier invoices with a clear GRNI trail.", metrics: [["PO-2048", "Sent to supplier"], ["Goods received", "Partial"], ["Supplier invoice", "Pending"], ["GRNI status", "₹18,400"]] },
  { name: "Accounting & P&L", title: "Understand the numbers behind the store", description: "Connect operational activity to double-entry records and financial statements.", metrics: [["Net sales", "₹4,82,500"], ["Gross profit", "₹1,08,400"], ["Operating expenses", "₹42,600"], ["Net profit", "₹65,800"]] },
  { name: "AI Insights", title: "Turn business signals into next steps", description: "Explainable insights highlight exceptions and show the data behind each recommendation.", metrics: [["Insight", "Fast-moving item"], ["Evidence", "Sales up 18%"], ["Stock cover", "3.2 days"], ["Suggested action", "Review reorder"]] }
];
const features = [
  ["⇧", "CSV Bulk Import", "Move product catalogues from spreadsheets with validation and opening-stock support."],
  ["◷", "Store-Day Cash Closing", "Reconcile expected cash, counted cash and payment totals at day end."],
  ["◎", "Customer CRM", "Keep customer profiles and purchase context connected to retail activity."],
  ["♙", "Staff RBAC", "Give each team member role-based access to the tools they need."],
  ["⌂", "Multi-store Architecture", "Keep store operations connected within a separated business workspace."],
  ["↗", "Payment Separation", "Retail sales settle to the retailer; TradiantQ collects Kinbu subscription fees."]
];

export default function HomePage() {
  const [cart, setCart] = useState<Record<string, number>>({ oil: 1, rice: 1 });
  const [payment, setPayment] = useState<"cash" | "split">("split");
  const [cashReceived, setCashReceived] = useState("500");
  const [activeModule, setActiveModule] = useState(0);
  const subtotal = useMemo(() => items.reduce((sum, item) => sum + item.price * (cart[item.id] ?? 0), 0), [cart]);
  const tax = Math.round(subtotal * 0.05 * 100) / 100;
  const total = subtotal + tax;
  const cashPart = payment === "split" ? Math.min(500, total) : total;
  const upiPart = payment === "split" ? Math.max(0, total - cashPart) : 0;
  const change = payment === "cash" ? Math.max(0, Number(cashReceived || 0) - total) : 0;
  function update(id: string, delta: number) { setCart(current => ({ ...current, [id]: Math.max(0, (current[id] ?? 0) + delta) })); }
  return <main className="public-site">
    <header className="public-header">
      <Link className="public-brand" href="/">Kinbu <span>Business OS by TradiantQ</span></Link>
      <nav aria-label="Main navigation"><Link href="/pricing">Pricing</Link><Link href="/about">About Us</Link><Link href="/contact">Contact Us</Link><Link className="public-login" href="/login">Sign in</Link><Link className="public-get-started" href="/signup">Get started</Link></nav>
    </header>
    <section className="public-hero">
      <div className="public-hero-inner">
        <div>
          <NewYearPromoBanner compact /><span className="public-kicker">RETAIL OPERATIONS, CONNECTED</span>
          <h1>Your store runs better when everything works together.</h1>
          <p className="public-hero-copy">Kinbu brings checkout, stock, purchasing, finance and your team into one retail Business OS — designed for the pace of everyday stores.</p>
          <div className="public-hero-actions"><Link className="public-hero-primary" href="/signup">Get Started</Link><a className="public-hero-secondary" href="#quick-bill">Try Live Demo ↓</a></div>
          <div className="public-proof"><span>POS and split tender</span><span>Inventory to accounting</span><span>Built for retail teams</span></div>
        </div>
        <div className="demo-pos" id="quick-bill">
          <div className="demo-pos-head"><div><strong>Quick Bill</strong><small>Interactive sample preview · INR</small></div><span className="demo-chip">LIVE PREVIEW</span></div>
          <div className="demo-pos-label">Tap an item to add it</div>
          <div className="demo-items">{items.map(item => <button type="button" className="demo-item" key={item.id} onClick={() => update(item.id, 1)}><strong>{item.name}</strong><small>₹{item.price.toFixed(2)} · {item.note}</small></button>)}</div>
          <div className="demo-cart"><div className="demo-pos-label">Your bill</div>
            {items.filter(item => (cart[item.id] ?? 0) > 0).map(item => <div className="demo-pos-line" key={item.id}><span>{item.name}</span><span className="demo-qty"><button aria-label={`Remove one ${item.name}`} onClick={() => update(item.id, -1)}>-</button>{cart[item.id]}<button aria-label={`Add one ${item.name}`} onClick={() => update(item.id, 1)}>+</button></span><strong>₹{(item.price * cart[item.id]).toFixed(2)}</strong></div>)}
            {subtotal === 0 && <p className="demo-pos-line">Add an item to start a sample bill.</p>}
            <div className="demo-pos-line"><span>Subtotal</span><strong>₹{subtotal.toFixed(2)}</strong></div><div className="demo-pos-line"><span>Sample tax (5%)</span><strong>₹{tax.toFixed(2)}</strong></div><div className="demo-pos-total"><span>Total payable</span><span>₹{total.toFixed(2)}</span></div>
            <div className="demo-pay-switch"><button className={payment === "cash" ? "active" : ""} onClick={() => setPayment("cash")}>Cash</button><button className={payment === "split" ? "active" : ""} onClick={() => setPayment("split")}>Cash / UPI Split</button></div>
            {payment === "cash" ? <label className="demo-payment-row"><span>Cash received ₹</span><input aria-label="Cash received" value={cashReceived} onChange={event => setCashReceived(event.target.value)} inputMode="decimal" style={{width:90,border:"1px solid #dce7df",borderRadius:6,padding:"5px"}} /></label> : <><div className="demo-payment-row"><span>Cash portion</span><strong>₹{cashPart.toFixed(2)}</strong></div><div className="demo-payment-row"><span>UPI portion</span><strong>₹{upiPart.toFixed(2)}</strong></div></>}
            {payment === "cash" && <div className="demo-payment-row"><span>Change due</span><strong>₹{change.toFixed(2)}</strong></div>}
          </div>
        </div>
      </div>
    </section>
    <section className="public-section-wrap">
      <div className="public-section-head"><div className="public-eyebrow">ONE CONNECTED WORKSPACE</div><h2>See how the work flows across your business.</h2><p>Explore a few of the everyday screens and workflows Kinbu brings together.</p></div>
      <div className="module-tabs" role="tablist" aria-label="Kinbu modules">{moduleData.map((module,index) => <button role="tab" aria-selected={activeModule === index} className={activeModule === index ? "active" : ""} key={module.name} onClick={() => setActiveModule(index)}>{module.name}</button>)}</div>
      <div className="module-preview" role="tabpanel"><div><div className="public-eyebrow">{moduleData[activeModule].name}</div><h3>{moduleData[activeModule].title}</h3><p>{moduleData[activeModule].description}</p></div><div className="module-preview-card"><strong>Workspace preview</strong><small style={{float:"right"}}>SAMPLE DATA</small>{moduleData[activeModule].metrics.map(([label,value]) => <div className="preview-metric" key={label}><span>{label}</span><b>{value}</b></div>)}</div></div>
    </section>
    <section className="public-section-wrap" style={{paddingTop:0}}>
      <div className="public-section-head"><div className="public-eyebrow">MORE CONTROL, LESS TOOL-SWITCHING</div><h2>Small details that keep the operation moving.</h2><p>Supporting capabilities are built into the same business workspace.</p></div>
      <div className="bento-grid">{features.map(([symbol,title,description]) => <article className="bento-card" key={title}><div className="bento-icon" aria-hidden="true">{symbol}</div><h3>{title}</h3><p>{description}</p></article>)}</div>
    </section>
    <section className="public-bottom-cta"><div><h2>Bring your retail operation together.</h2><p>Start with Kinbu and build a clearer view of every store day.</p></div><Link href="/signup">Get Started</Link></section>
    <footer className="public-footer"><span>© 2026 Kinbu by TradiantQ. All rights reserved.</span><nav aria-label="Legal and company links"><Link href="/pricing">Pricing</Link><Link href="/about">About Us</Link><Link href="/contact">Contact Us</Link><Link href="/privacy-policy">Privacy Policy</Link><Link href="/terms-and-conditions">Terms & Conditions</Link><Link href="/refund-cancellation-policy">Refund & Cancellation</Link></nav></footer>
  </main>;
}
