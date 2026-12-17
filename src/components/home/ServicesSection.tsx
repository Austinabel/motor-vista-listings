import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SectionHeading } from "@/components/home/SectionHeading";
import { serviceIcon } from "@/components/services/ServiceBits";
import { SERVICE_CATEGORIES } from "@/lib/services";
import { categoryCounts } from "@/services/serviceProviders";

export const ServicesSection = () => {
  // Counts come from approved providers only; before the directory is switched on the tiles still link to it
  const { data: counts } = useQuery({ queryKey: ["services", "counts"], queryFn: categoryCounts, retry: false, staleTime: 5 * 60_000 });

  return (
    <section id="services" className="scroll-mt-24 border-y bg-secondary/50">
      <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 md:py-16 lg:px-8">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <SectionHeading
            title="Auto services near you"
            subtitle="Mechanics, electricians, panel beaters and inspectors, in the same place you find your car."
            icon={Wrench}
          />
          <Button asChild variant="outline" className="self-start">
            <Link to="/services">All auto services <ArrowRight className="ml-1 h-4 w-4" /></Link>
          </Button>
        </div>

        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {SERVICE_CATEGORIES.map(({ slug, label, hint }) => {
            const Icon = serviceIcon(slug);
            const count = counts?.[slug] ?? 0;
            return (
              <li key={slug}>
                <Link to={`/services/${slug}`} className="flex h-full items-center gap-4 rounded-2xl border bg-card p-4 transition hover:border-primary/40 hover:shadow-sm md:p-5">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-brand-dark text-gold">
                    <Icon className="h-6 w-6" />
                  </span>
                  <span className="min-w-0">
                    <span className="block font-bold">{label}</span>
                    <span className="block text-sm text-muted-foreground">{count ? `${count} ${count === 1 ? "provider" : "providers"}` : hint}</span>
                  </span>
                </Link>
              </li>
            );
          })}
          <li>
            <Link to="/services/register" className="flex h-full items-center gap-4 rounded-2xl border-2 border-dashed border-primary/40 bg-card p-4 transition hover:border-primary md:p-5">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gold text-gold-foreground">
                <Wrench className="h-6 w-6" />
              </span>
              <span className="min-w-0">
                <span className="block font-bold">Offer a service?</span>
                <span className="block text-sm text-muted-foreground">List for free</span>
              </span>
            </Link>
          </li>
        </ul>
      </div>
    </section>
  );
};
