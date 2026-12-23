import { DashboardShell } from "@/components/dashboard-shell";

const quickLinks = [
  { title: "Open the store day", detail: "Record opening float and start the day's operations.", href: "/operations", number: "01" },
  { title: "Add products", detail: "Create the catalogue and barcode identifiers.", href: "/products", number: "02" },
  { title: "Receive stock", detail: "Record supplier deliveries and update inventory.", href: "/purchasing", number: "03" },
  { title: "Start checkout", detail: "Create a sale using server-verified catalogue prices.", href: "/pos", number: "04" }
];

export default function DashboardPage() {
  return <DashboardShell title="Overview" description="Your store's operational workspace.">
    <div className="dashboard-welcome"><div><div className="eyebrow light">BUSINESS WORKSPACE</div><h2>Good operations start<br />with reliable records.</h2><p>Use the workflows below to configure and operate your store.</p></div><div className="welcome-symbol">B<span>OS</span></div></div>
    <div className="section-heading"><div><div className="eyebrow">GETTING STARTED</div><h2>Core workflows</h2></div><span className="muted">Initial retail foundation</span></div>
    <div className="quick-grid">{quickLinks.map((item) => <a className="quick-card" href={item.href} key={item.number}><span className="quick-number">{item.number}</span><h3>{item.title}</h3><p>{item.detail}</p><span className="quick-arrow">Open workflow →</span></a>)}</div>
    <div className="notice-panel"><strong>Development environment</strong><p>This application is still under development. Do not use it to process live customer transactions or maintain production stock/accounting records.</p></div>
  </DashboardShell>;
}
