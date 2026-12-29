import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { plans } from "@/lib/plans"
import { cn } from "@/lib/utils"

export function Pricing() {
  return (
    <section id="pricing" className="bg-muted/40 px-6 py-16">
      <h2 className="text-center text-3xl font-bold">Pick a plan</h2>
      <div className="mx-auto mt-8 grid max-w-5xl gap-6 md:grid-cols-3">
        {plans.map((plan) => (
          <Card key={plan.name} className={cn("relative", plan.popular && "border-primary")}>
            {plan.popular && <Badge className="absolute top-4 right-4">Most liked</Badge>}
            <CardHeader>
              <CardTitle>{plan.name}</CardTitle>
              <p className="text-4xl font-bold">{plan.price}</p>
            </CardHeader>
            <CardContent>
              <ul className="space-y-2 text-sm">
                {plan.points.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </CardContent>
            <CardFooter>
              <Button className="w-full" variant={plan.popular ? "default" : "outline"}>
                Choose {plan.name}
              </Button>
            </CardFooter>
          </Card>
        ))}
      </div>
      <Card className="mx-auto mt-6 max-w-5xl">
        <CardHeader>
          <CardTitle>Not sure yet?</CardTitle>
        </CardHeader>
        <CardContent>Write to us &amp; we will help you choose.</CardContent>
      </Card>
    </section>
  )
}
