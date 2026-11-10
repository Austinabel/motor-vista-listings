import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, BadgeCheck, CircleDashed, ShieldCheck, Sprout } from "lucide-react";
import { TRUST_LABELS, TRUST_RULES, trustBadges, trustFacts, trustLevel, type TrustLevel } from "@/lib/trust";
import { getSellerTrust } from "@/services/trust";

const LOOK: Record<TrustLevel, { icon: typeof ShieldCheck; pill: string }> = {
  trusted: { icon: ShieldCheck, pill: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" },
  building: { icon: CircleDashed, pill: "bg-muted text-foreground" },
  new: { icon: Sprout, pill: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200" },
  caution: { icon: AlertTriangle, pill: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200" },
};

/** What buyers see about how a seller behaves on Motorcars: a level from published rules, and the facts behind it. */
export const SellerTrust = ({ sellerId }: { sellerId: string }) => {
  const { data } = useQuery({
    queryKey: ["seller-trust", sellerId],
    queryFn: async () => (await getSellerTrust([sellerId]))[0] ?? null,
    retry: false,
    staleTime: 5 * 60_000,
  });
  // Hidden until there is a record to show (also while the database update isn't applied yet)
  if (!data) return null;

  const level = trustLevel(data);
  const { icon: Icon, pill } = LOOK[level];
  const facts = trustFacts(data);
  const badges = trustBadges(data);

  return (
    <section className="rounded-2xl border bg-card p-5 shadow-sm" aria-labelledby="seller-trust-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="seller-trust-title" className="text-lg font-bold">Seller trust record</h2>
        <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold ${pill}`}>
          <Icon className="h-4 w-4" />
          {TRUST_LABELS[level]}
        </span>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">{TRUST_RULES[level]}</p>

      {facts.length > 0 && (
        <ul className="mt-4 space-y-1.5 text-sm">
          {facts.map((fact) => (
            <li key={fact} className="flex gap-2">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
              {fact}
            </li>
          ))}
        </ul>
      )}

      {badges.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2">
          {badges.map((badge) => (
            <span key={badge} className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium">
              {!badge.startsWith("On Motorcars") && <BadgeCheck className="h-3.5 w-3.5 text-primary" />}
              {badge}
            </span>
          ))}
        </div>
      )}

      <details className="mt-4 text-sm">
        <summary className="cursor-pointer font-medium text-primary">How this record works</summary>
        <div className="mt-2 space-y-2 text-muted-foreground">
          <p>
            Motorcars counts this from what happens on the site: replies in WaveChat, receipts buyers confirm, stock checks
            and reports Motorcars upheld. Sellers can't edit it or pay for it.
          </p>
          <ul className="space-y-1">
            {(Object.keys(TRUST_RULES) as TrustLevel[]).map((key) => (
              <li key={key}><span className="font-semibold text-foreground">{TRUST_LABELS[key]}:</span> {TRUST_RULES[key]}</li>
            ))}
          </ul>
        </div>
      </details>
    </section>
  );
};
