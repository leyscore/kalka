import type { Metadata } from "next"
import { Footer } from "@/components/site/footer"
import { Header } from "@/components/site/header"
import "./globals.css"

export const metadata: Metadata = {
  title: "Harbor",
  description: "A quiet place for the sites you look after",
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased">
        <Header />
        {children}
        <Footer />
      </body>
    </html>
  )
}
