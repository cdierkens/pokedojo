import { Links, Meta, NavLink, Outlet, Scripts, ScrollRestoration } from "react-router";
import "@pokedojo/ui/src/globals.css";
import "./tailwind.css";

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <Links />
      </head>
      <body className="bg-background text-foreground antialiased min-h-screen flex flex-col">
        <header className="border-b border-border/50 bg-background/50 backdrop-blur-md sticky top-0 z-50">
          <nav className="container mx-auto px-6 h-16 flex items-center justify-between">
            <NavLink to="/" className="text-xl font-bold tracking-tighter flex items-center gap-2">
              <span className="text-brand">Poke</span>Dojo
            </NavLink>
            <div className="flex gap-8 items-center text-sm font-medium">
              <NavLink 
                to="/academy" 
                className={({ isActive }) => isActive ? "text-brand" : "text-content-subtle hover:text-foreground transition-colors"}
              >
                Academy
              </NavLink>
              <NavLink 
                to="/gyms" 
                className={({ isActive }) => isActive ? "text-brand" : "text-content-subtle hover:text-foreground transition-colors"}
              >
                Dojo
              </NavLink>
              <NavLink 
                to="/glossary" 
                className={({ isActive }) => isActive ? "text-brand" : "text-content-subtle hover:text-foreground transition-colors"}
              >
                Glossary
              </NavLink>
              <NavLink 
                to="/articles" 
                className={({ isActive }) => isActive ? "text-brand" : "text-content-subtle hover:text-foreground transition-colors"}
              >
                Articles
              </NavLink>
            </div>
          </nav>
        </header>
        <main className="flex-grow">
          {children}
        </main>
        <footer className="border-t border-border/30 py-12 bg-surface-sunken/50">
          <div className="container mx-auto px-6 text-center text-content-subtle text-sm">
            <p>© {new Date().getFullYear()} PokeDojo. Train the logic. Master the game.</p>
          </div>
        </footer>
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return <Outlet />;
}
