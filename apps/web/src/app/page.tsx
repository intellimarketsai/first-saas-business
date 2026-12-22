const modules = [
  { name: "Point of Sale", description: "Create sales, accept payments and issue receipts.", status: "Building first" },
  { name: "Products & Inventory", description: "Manage the catalogue, stock balances and movements.", status: "Building first" },
  { name: "Purchasing", description: "Manage suppliers, purchase orders and goods received.", status: "Planned" },
  { name: "Customers", description: "Maintain customer profiles and purchase history.", status: "Planned" },
  { name: "Reports", description: "Review sales, margins and stock performance.", status: "Planned" },
  { name: "Business Intelligence", description: "Turn verified business records into useful insights.", status: "Later" }
];

export default function Home() {
  return (
    <main className="shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark">B</span><span>Business OS</span></div>
        <div className="workspace-label">WORKSPACE</div>
        <a className="nav-item active" href="/">Overview</a>
        <a className="nav-item" href="#modules">Modules</a>
        <div className="sidebar-note">Development environment<br /><strong>Not for live transactions</strong></div>
      </aside>
      <section className="main">
        <header className="topbar">
          <div><div className="eyebrow">RETAIL OPERATIONS</div><h1>Business overview</h1></div>
          <span className="environment">Foundation · v0.1</span>
        </header>
        <section className="welcome">
          <div>
            <div className="eyebrow light">PRODUCT FOUNDATION</div>
            <h2>One connected system<br />for everyday retail.</h2>
            <p>We are building our own POS and business management platform, starting with reliable sales and inventory workflows.</p>
          </div>
          <div className="welcome-orbit" aria-hidden="true"><span>POS</span><i>＋</i><span>STOCK</span></div>
        </section>
        <section className="section-head" id="modules">
          <div><div className="eyebrow">PRODUCT ROADMAP</div><h2>Modules</h2></div>
          <span className="muted">The first release is intentionally focused.</span>
        </section>
        <div className="module-grid">
          {modules.map((module, index) => (
            <article className="module-card" key={module.name}>
              <div className="module-top"><span className="module-index">0{index + 1}</span><span className={module.status === "Building first" ? "status current" : "status"}>{module.status}</span></div>
              <h3>{module.name}</h3><p>{module.description}</p>
            </article>
          ))}
        </div>
        <footer>Business OS · Early development foundation · Sample interface only</footer>
      </section>
    </main>
  );
}
