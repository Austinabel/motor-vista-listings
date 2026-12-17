import { useMemo } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, ArrowLeft, RefreshCw, Search, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Footer } from "@/components/Footer";
import { ProviderCard, serviceIcon } from "@/components/services/ServiceBits";
import { usePageMeta } from "@/hooks/usePageMeta";
import { NIGERIAN_STATES } from "@/lib/nigeria";
import { SERVICE_CATEGORIES, isServiceCategory, serviceLabel } from "@/lib/services";
import { ServicesNotReadyError, categoryCounts, listProviders } from "@/services/serviceProviders";

const selectClass =
  "h-11 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring sm:w-56";

/** The auto services directory: /services for everything, /services/:category for one service type. */
const Services = () => {
  const { category } = useParams();
  const [params, setParams] = useSearchParams();
  const search = params.get("q") ?? "";
  const state = params.get("state") ?? "";
  const comesToYou = params.get("mobile") === "1";
  const emergency = params.get("emergency") === "1";
  const chosen = category && isServiceCategory(category) ? SERVICE_CATEGORIES.find((item) => item.slug === category) : undefined;

  usePageMeta({
    title: chosen ? `${chosen.label} near you` : "Auto services near you",
    description: chosen
      ? `Find ${chosen.label.toLowerCase()} across Nigeria on Motorcars. Every provider is reviewed by our team.`
      : "Find mechanics, auto electricians, panel beaters, inspectors and more across Nigeria. Every provider is reviewed by our team.",
  });

  const update = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const providersQuery = useQuery({
    queryKey: ["services", "providers", chosen?.slug ?? "", state],
    queryFn: () => listProviders(chosen?.slug, state),
    retry: (count, error) => !(error instanceof ServicesNotReadyError) && count < 1,
    staleTime: 2 * 60_000,
  });
  const countsQuery = useQuery({
    queryKey: ["services", "counts"],
    queryFn: categoryCounts,
    retry: false,
    staleTime: 5 * 60_000,
    enabled: !chosen,
  });

  const providers = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    return (providersQuery.data ?? []).filter((provider) => {
      const text = `${provider.name} ${provider.area} ${provider.description ?? ""} ${provider.categories.map(serviceLabel).join(" ")}`.toLowerCase();
      return words.every((word) => text.includes(word)) && (!comesToYou || provider.mobileService) && (!emergency || provider.emergency);
    });
  }, [providersQuery.data, search, comesToYou, emergency]);

  if (category && !chosen) return <Navigate to="/services" replace />;

  const notReady = providersQuery.error instanceof ServicesNotReadyError;
  const counts = countsQuery.data ?? {};
  const filtered = Boolean(search || comesToYou || emergency);
  const where = state ? ` in ${state === "FCT" ? "Abuja" : state}` : "";

  return (
    <div className="min-h-screen bg-background">
      <section className="bg-brand-dark text-primary-foreground">
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 md:py-16 lg:px-8">
          {chosen && (
            <Link to="/services" className="mb-4 inline-flex items-center gap-1 text-sm font-semibold text-gold hover:underline">
              <ArrowLeft className="h-4 w-4" />All auto services
            </Link>
          )}
          <p className="text-sm font-bold uppercase tracking-[0.2em] text-gold">Auto services</p>
          <h1 className="mt-3 text-4xl font-extrabold md:text-5xl">{chosen ? chosen.label : "Auto services near you"}</h1>
          <p className="mt-3 max-w-2xl text-lg text-primary-foreground/80">
            {chosen
              ? `${chosen.hint}. Every provider here was reviewed by our team before appearing.`
              : "Mechanics, electricians, panel beaters, inspectors and more. Every provider here was reviewed by our team before appearing."}
          </p>
        </div>
      </section>

      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        {!chosen && !notReady && (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" aria-label="Service types">
            {SERVICE_CATEGORIES.map(({ slug, label }) => {
              const Icon = serviceIcon(slug);
              const count = counts[slug] ?? 0;
              return (
                <li key={slug}>
                  <Link
                    to={`/services/${slug}${state ? `?state=${encodeURIComponent(state)}` : ""}`}
                    className="flex h-full items-center gap-3 rounded-2xl border bg-card p-3 transition hover:border-primary/40 hover:shadow-sm md:p-4"
                  >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-dark text-gold">
                      <Icon className="h-5 w-5" />
                    </span>
                    <span className="min-w-0">
                      <span className="block font-bold leading-tight">{label}</span>
                      <span className="block text-xs text-muted-foreground">
                        {countsQuery.data ? (count ? `${count} ${count === 1 ? "provider" : "providers"}` : "Be the first") : " "}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}

        {chosen && (
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0" aria-label="Other service types">
            {SERVICE_CATEGORIES.map(({ slug, label }) => (
              <Link
                key={slug}
                to={`/services/${slug}${params.toString() ? `?${params.toString()}` : ""}`}
                aria-current={slug === chosen.slug ? "page" : undefined}
                className={`shrink-0 rounded-full border px-3 py-1.5 text-sm font-semibold ${slug === chosen.slug ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-primary/40"}`}
              >
                {label}
              </Link>
            ))}
          </div>
        )}

        {!notReady && (
          <div className="mt-6 flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-sm">
            <div className="flex flex-col gap-3 sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  aria-label="Search providers"
                  placeholder="Search by name, area or service"
                  defaultValue={search}
                  onChange={(event) => update("q", event.target.value.trim())}
                  className="h-11 pl-9"
                />
              </div>
              <select aria-label="State" className={selectClass} value={state} onChange={(event) => update("state", event.target.value)}>
                <option value="">All states</option>
                {NIGERIAN_STATES.map((name) => <option key={name} value={name}>{name === "FCT" ? "Abuja (FCT)" : name}</option>)}
              </select>
            </div>
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" className="h-4 w-4 accent-primary" checked={comesToYou} onChange={(event) => update("mobile", event.target.checked ? "1" : "")} />
                Comes to you
              </label>
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" className="h-4 w-4 accent-primary" checked={emergency} onChange={(event) => update("emergency", event.target.checked ? "1" : "")} />
                Emergency call-outs
              </label>
            </div>
          </div>
        )}

        <div className="mt-6" aria-live="polite">
          {providersQuery.isLoading && (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }, (_, index) => <div key={index} className="h-72 animate-pulse rounded-2xl bg-muted" />)}
            </div>
          )}
          {notReady && (
            <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed bg-card p-10 text-center">
              <Wrench className="h-10 w-10 text-muted-foreground" />
              <p className="text-lg font-semibold">The auto services directory is opening soon.</p>
              <p className="max-w-md text-muted-foreground">We're getting it ready for mechanics and other providers to join. Check back shortly.</p>
            </div>
          )}
          {providersQuery.isError && !notReady && (
            <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed bg-card p-8 text-center">
              <AlertCircle className="h-8 w-8 text-destructive" />
              <p className="font-medium">We couldn't load providers.</p>
              <Button variant="outline" onClick={() => providersQuery.refetch()}><RefreshCw className="mr-2 h-4 w-4" />Try again</Button>
            </div>
          )}
          {providersQuery.data && (
            <>
              <h2 className="text-xl font-extrabold">
                {providers.length > 0
                  ? `${providers.length} ${chosen ? chosen.label.toLowerCase() : providers.length === 1 ? "provider" : "providers"}${where}`
                  : ""}
              </h2>
              {providers.length === 0 ? (
                <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed bg-card p-10 text-center">
                  <Wrench className="h-10 w-10 text-muted-foreground" />
                  <p className="text-lg font-semibold">
                    {filtered
                      ? "No providers match your search."
                      : `No ${chosen ? chosen.label.toLowerCase() : "providers"} are listed${where} yet.`}
                  </p>
                  {filtered ? (
                    <Button variant="outline" onClick={() => setParams(state ? new URLSearchParams({ state }) : new URLSearchParams(), { replace: true })}>Clear search</Button>
                  ) : (
                    <>
                      <p className="max-w-md text-muted-foreground">Do you offer this service? Be the first provider here. Listing is free.</p>
                      <Button asChild><Link to="/services/register">List your service for free</Link></Button>
                    </>
                  )}
                </div>
              ) : (
                <div className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {providers.map((provider) => <ProviderCard key={provider.id} provider={provider} />)}
                </div>
              )}
            </>
          )}
        </div>

        {!notReady && (
          <div className="mt-12 flex flex-col items-start justify-between gap-4 rounded-2xl bg-primary p-6 text-primary-foreground sm:flex-row sm:items-center md:p-8">
            <div>
              <p className="text-xl font-extrabold">Fix, inspect or move cars for a living?</p>
              <p className="text-primary-foreground/80">Workshops and individual mechanics can list for free. Our team reviews every provider.</p>
            </div>
            <Button asChild className="bg-gold text-gold-foreground hover:bg-gold/90">
              <Link to="/services/register">List your service</Link>
            </Button>
          </div>
        )}
      </div>
      <Footer />
    </div>
  );
};

export default Services;
