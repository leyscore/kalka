"use client"

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"

const questions = [
  { q: "Can I leave?", a: "Whenever you want, with all your files." },
  { q: "Who owns my work?", a: "You do." },
]

export function Faq() {
  return (
    <section className="mx-auto max-w-2xl px-6 py-16">
      <h2 className="text-3xl font-bold">Questions</h2>
      <Accordion type="single" collapsible defaultValue="q0">
        {questions.map((x, i) => (
          <AccordionItem key={x.q} value={`q${i}`}>
            <AccordionTrigger>{x.q}</AccordionTrigger>
            <AccordionContent>{x.a}</AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </section>
  )
}
