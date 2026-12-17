import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Calendar, Car, Clock, MapPin, MessageCircle, Navigation as MapIcon, Phone, ShieldAlert, Truck, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Footer } from "@/components/Footer";
import { ProviderKindBadge, serviceIcon } from "@/components/services/ServiceBits";
import { usePageMeta } from "@/hooks/usePageMeta";
import { toWhatsAppNumber } from "@/lib/format";
import { providerPlace, serviceLabel } from "@/lib/services";
import { getProvider } from "@/services/serviceProviders";

const mapsLink = (parts: (string | null)[]) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(parts.filter(Boolean).join(", ") + ", Nigeria")}`;

const ServiceProvider = () => {
  const { id = "" } = useParams();
  const [photo, setPhoto] = useState(0);
  const { data: provider, isLoading, isError } = useQuery({
    queryKey: ["services", "provider", id],
    queryFn: () => getProvider(id),
    retry: 1,
  });

  usePageMeta({
    title: provider ? `${provider.name}, ${providerPlace(provider)}` : "Auto service provider",
    description: provider
      ? `${provider.categories.map(serviceLabel).join(", ")} in ${providerPlace(provider)}. Reviewed by Motorcars.`
      : undefined,
    image: provider?.photoUrls[0],
  });

  if (isLoading) {
    return <div className="mx-auto max-w-5xl px-4 py-10"><div className="h-80 animate-pulse rounded-3xl bg-muted" /></div>;
  }
  if (isError || !provider) {
    return (
      <div className="min-h-screen bg-background">
        <div className="mx-auto flex max-w-xl flex-col items-center gap-3 px-4 py-20 text-center">
          <Wrench className="h-10 w-10 text-muted-foreground" />
          <h1 className="text-2xl font-extrabold">This provider isn't listed</h1>
          <p className="text-muted-foreground">They may have left the directory or be waiting for review.</p>
          <Button asChild><Link to="/services">See all auto services</Link></Button>
        </div>
        <Footer />
      </div>
    );
  }

  const whatsapp = toWhatsAppNumber(provider.whatsapp ?? provider.phone);
  const greeting = encodeURIComponent(`Hello ${provider.name}, I found you on Motorcars.ng. `);
  const photos = provider.photoUrls;

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 lg:px-8">
        <Link to="/services" className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline">
          <ArrowLeft className="h-4 w-4" />All auto services
        </Link>

        <section className="mt-4 overflow-hidden rounded-3xl bg-brand-dark text-primary-foreground shadow-lg">
          {photos.length > 0 && (
            <div className="bg-black">
              <img src={photos[photo]} alt={`${provider.name}, photo ${photo + 1}`} className="mx-auto max-h-[420px] w-full object-contain" />
              {photos.length > 1 && (
                <div className="flex gap-2 overflow-x-auto p-2" aria-label="Photos">
                  {photos.map((url, index) => (
                    <button
                      key={url}
                      type="button"
                      onClick={() => setPhoto(index)}
                      aria-label={`Show photo ${index + 1}`}
                      aria-current={index === photo}
                      className={`h-14 w-20 shrink-0 overflow-hidden rounded-md border-2 ${index === photo ? "border-gold" : "border-transparent opacity-70"}`}
                    >
                      <img src={url} alt="" className="h-full w-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="flex flex-col gap-6 p-6 md:flex-row md:items-start md:p-8">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold uppercase tracking-[0.2em] text-gold">Auto services</p>
              <h1 className="mt-2 text-3xl font-extrabold md:text-4xl">{provider.name}</h1>
              <ProviderKindBadge kind={provider.kind} verified={provider.verifiedBusiness} className="mt-2" />
              <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-primary-foreground/80">
                <span className="inline-flex items-center gap-1.5"><MapPin className="h-4 w-4" />{providerPlace(provider)}</span>
                {provider.yearsExperience !== null && provider.yearsExperience > 0 && (
                  <span className="inline-flex items-center gap-1.5"><Calendar className="h-4 w-4" />{provider.yearsExperience} years' experience</span>
                )}
                {provider.mobileService && <span className="inline-flex items-center gap-1.5"><Truck className="h-4 w-4" />Comes to you</span>}
                {provider.emergency && <span className="inline-flex items-center gap-1.5"><Clock className="h-4 w-4" />Emergency call-outs</span>}
              </div>
            </div>
            <div className="flex shrink-0 flex-col gap-2 sm:flex-row md:flex-col">
              <Button asChild size="lg" className="rounded-xl bg-gold text-gold-foreground hover:bg-gold/90">
                <a href={`tel:${provider.phone}`}><Phone className="mr-2 h-4 w-4" />Call {provider.phone}</a>
              </Button>
              {whatsapp && (
                <Button asChild variant="outline" size="lg" className="rounded-xl border-primary-foreground/40 bg-transparent text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground">
                  <a href={`https://wa.me/${whatsapp}?text=${greeting}`} target="_blank" rel="noopener noreferrer"><MessageCircle className="mr-2 h-4 w-4" />WhatsApp</a>
                </Button>
              )}
            </div>
          </div>
        </section>

        <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            {provider.description && (
              <section className="rounded-2xl border bg-card p-5">
                <h2 className="text-lg font-extrabold">About</h2>
                <p className="mt-2 whitespace-pre-line text-muted-foreground">{provider.description}</p>
              </section>
            )}
            <section className="rounded-2xl border bg-card p-5">
              <h2 className="text-lg font-extrabold">Services</h2>
              <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {provider.categories.map((slug) => {
                  const Icon = serviceIcon(slug);
                  return (
                    <li key={slug}>
                      <Link to={`/services/${slug}`} className="flex items-center gap-3 rounded-xl bg-muted/60 p-3 font-semibold hover:bg-muted">
                        <Icon className="h-5 w-5 text-primary" />{serviceLabel(slug)}
                      </Link>
                    </li>
                  );
                })}
              </ul>
              {provider.brands.length > 0 && (
                <>
                  <h3 className="mt-5 flex items-center gap-2 font-bold"><Car className="h-4 w-4" />Car brands they work on</h3>
                  <p className="mt-1 text-muted-foreground">{provider.brands.join(", ")}</p>
                </>
              )}
            </section>
          </div>

          <aside className="space-y-6">
            <section className="rounded-2xl border bg-card p-5">
              <h2 className="text-lg font-extrabold">Where to find them</h2>
              {provider.address ? (
                <p className="mt-2">{provider.address}</p>
              ) : (
                <p className="mt-2 text-muted-foreground">{provider.mobileService ? "Works from different spots and comes to you." : "Call for directions."}</p>
              )}
              <p className="text-muted-foreground">{providerPlace(provider)}</p>
              {provider.landmark && <p className="mt-2 text-sm"><span className="font-semibold">Landmark:</span> {provider.landmark}</p>}
              {provider.address && (
                <Button asChild variant="outline" size="sm" className="mt-3">
                  <a href={mapsLink([provider.address, provider.area, provider.state])} target="_blank" rel="noopener noreferrer"><MapIcon className="mr-2 h-4 w-4" />Open in Maps</a>
                </Button>
              )}
              {provider.openingHours && (
                <>
                  <h3 className="mt-5 flex items-center gap-2 font-bold"><Clock className="h-4 w-4" />Opening hours</h3>
                  <p className="mt-1 text-muted-foreground">{provider.openingHours}</p>
                </>
              )}
            </section>
            <section className="rounded-2xl border border-gold/50 bg-gold/10 p-5 text-sm">
              <p className="flex items-center gap-2 font-bold"><ShieldAlert className="h-4 w-4" />Before work starts</p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
                <li>Agree on the price and the work in writing, even on WhatsApp.</li>
                <li>Ask to see old parts that are replaced.</li>
                <li>Motorcars doesn't take payments for services. Pay the provider directly.</li>
              </ul>
            </section>
          </aside>
        </div>
      </div>
      <Footer />
    </div>
  );
};

export default ServiceProvider;
