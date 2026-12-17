import { Link } from "react-router-dom";
import {
  BadgeCheck, BatteryCharging, Car, ClipboardCheck, Clock, Cog, MapPin, Package, Paintbrush, PanelTop, ScanSearch, Snowflake, Truck, User, Wrench,
  type LucideIcon,
} from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { providerPlace, serviceLabel, type ServiceCategory } from "@/lib/services";
import type { ProviderSummary } from "@/services/serviceProviders";

export const SERVICE_ICONS: Record<ServiceCategory, LucideIcon> = {
  mechanics: Wrench,
  "auto-electricians": BatteryCharging,
  "panel-beaters": Car,
  painters: Paintbrush,
  diagnostics: ScanSearch,
  "tyres-wheels": Cog,
  "ac-technicians": Snowflake,
  "vehicle-inspection": ClipboardCheck,
  "spare-parts": Package,
  "auto-glass": PanelTop,
  "vehicle-transport": Truck,
};

export const serviceIcon = (slug: string): LucideIcon => SERVICE_ICONS[slug as ServiceCategory] ?? Wrench;

/** Workshops whose CAC papers our team checked; individuals are labelled as such, never as unverified. */
export const ProviderKindBadge = ({ kind, verified, className = "" }: { kind: "business" | "individual"; verified: boolean; className?: string }) => {
  if (verified) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span tabIndex={0} className={`inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-bold text-primary ${className}`}>
            <BadgeCheck className="h-3.5 w-3.5" />Verified business
          </span>
        </TooltipTrigger>
        <TooltipContent className="max-w-xs">
          Motorcars checked this workshop's CAC registration. It doesn't guarantee the quality of any job: agree on the
          price and the work before it starts.
        </TooltipContent>
      </Tooltip>
    );
  }
  return (
    <span className={`inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground ${className}`}>
      {kind === "individual" ? <User className="h-3.5 w-3.5" /> : <Wrench className="h-3.5 w-3.5" />}
      {kind === "individual" ? "Individual" : "Business"}
    </span>
  );
};

export const ProviderCard = ({ provider }: { provider: ProviderSummary }) => (
  <Link
    to={`/services/provider/${provider.id}`}
    className="group flex h-full flex-col overflow-hidden rounded-2xl border bg-card shadow-sm transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md"
  >
    <div className="aspect-[16/9] bg-muted">
      {provider.photoUrl ? (
        <img src={provider.photoUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
      ) : (
        <div className="flex h-full items-center justify-center bg-brand-dark text-4xl font-black text-gold">
          {provider.name.charAt(0).toUpperCase()}
        </div>
      )}
    </div>
    <div className="flex flex-1 flex-col p-4">
      <p className="line-clamp-1 text-lg font-bold group-hover:underline">{provider.name}</p>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <ProviderKindBadge kind={provider.kind} verified={provider.verifiedBusiness} />
      </div>
      <p className="mt-2 flex items-center gap-1 text-sm text-muted-foreground"><MapPin className="h-3.5 w-3.5 shrink-0" />{providerPlace(provider)}</p>
      <p className="mt-2 line-clamp-1 text-sm">{provider.categories.map(serviceLabel).join(" · ")}</p>
      <div className="mt-auto flex flex-wrap gap-1.5 pt-3">
        {provider.mobileService && <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-accent-foreground">Comes to you</span>}
        {provider.emergency && (
          <span className="inline-flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-accent-foreground">
            <Clock className="h-3 w-3" />Emergency
          </span>
        )}
        {provider.yearsExperience !== null && provider.yearsExperience > 0 && (
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">{provider.yearsExperience} yrs experience</span>
        )}
      </div>
    </div>
  </Link>
);
