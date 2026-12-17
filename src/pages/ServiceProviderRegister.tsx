import { useEffect, useState, type FormEvent } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2, Clock, ExternalLink, FileText, ImagePlus, Loader2, Wrench, X, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Footer } from "@/components/Footer";
import { serviceIcon } from "@/components/services/ServiceBits";
import { useAuth } from "@/contexts/AuthContext";
import { usePageMeta } from "@/hooks/usePageMeta";
import { NIGERIAN_STATES } from "@/lib/nigeria";
import { loginPathFor } from "@/lib/redirect";
import {
  MAX_PROVIDER_CATEGORIES, MAX_PROVIDER_PHOTOS, PROVIDER_STATUS_TEXT, SERVICE_CATEGORIES, isCacNumber, normaliseNigerianPhone, parseBrands,
  type ProviderKind, type ProviderStatus,
} from "@/lib/services";
import { watermarkPhoto } from "@/lib/watermark";
import {
  ServicesNotReadyError, getMyProvider, removeProviderPhoto, saveMyProvider, uploadProviderDocument, uploadProviderPhoto, type ProviderRecord,
} from "@/services/serviceProviders";

const selectClass = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring";

interface Form {
  kind: ProviderKind | "";
  name: string;
  categories: string[];
  description: string;
  state: string;
  area: string;
  address: string;
  landmark: string;
  phone: string;
  whatsapp: string;
  brands: string;
  openingHours: string;
  yearsExperience: string;
  mobileService: boolean;
  emergency: boolean;
  photoUrls: string[];
  cacNumber: string;
  documentPath: string | null;
}

const EMPTY: Form = {
  kind: "", name: "", categories: [], description: "", state: "", area: "", address: "", landmark: "", phone: "", whatsapp: "",
  brands: "", openingHours: "", yearsExperience: "", mobileService: false, emergency: false, photoUrls: [], cacNumber: "", documentPath: null,
};

const fromRecord = (record: ProviderRecord): Form => ({
  kind: record.kind,
  name: record.name,
  categories: record.categories,
  description: record.description ?? "",
  state: record.state,
  area: record.area,
  address: record.address ?? "",
  landmark: record.landmark ?? "",
  phone: record.phone,
  whatsapp: record.whatsapp ?? "",
  brands: record.brands.join(", "),
  openingHours: record.openingHours ?? "",
  yearsExperience: record.yearsExperience === null ? "" : String(record.yearsExperience),
  mobileService: record.mobileService,
  emergency: record.emergency,
  photoUrls: record.photoUrls,
  cacNumber: record.cacNumber ?? "",
  documentPath: record.documentPath,
});

const STATUS_STYLE: Record<ProviderStatus, { icon: typeof Clock; tone: string; title: string }> = {
  pending: { icon: Clock, tone: "border-gold/60 bg-gold/10", title: "Waiting for review" },
  approved: { icon: CheckCircle2, tone: "border-primary/40 bg-primary/5", title: "Listed in the directory" },
  rejected: { icon: XCircle, tone: "border-destructive/40 bg-destructive/5", title: "Not approved yet" },
  suspended: { icon: AlertCircle, tone: "border-destructive/40 bg-destructive/5", title: "Suspended" },
};

/** Sign-up for providers, and the page they come back to for their status and edits. */
const ServiceProviderRegister = () => {
  usePageMeta({ title: "List your auto service", description: "Mechanics, workshops and other auto-service providers can list on Motorcars for free." });
  const { user, loading } = useAuth();
  const location = useLocation();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<Form>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [photoBusy, setPhotoBusy] = useState(0);
  const [docBusy, setDocBusy] = useState(false);

  const mine = useQuery({
    queryKey: ["services", "mine", user?.id],
    queryFn: () => getMyProvider(user!.id),
    enabled: Boolean(user),
    retry: (count, error) => !(error instanceof ServicesNotReadyError) && count < 1,
  });
  const record = mine.data ?? null;

  useEffect(() => {
    if (record) setForm(fromRecord(record));
  }, [record]);

  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: "" }));
  };

  const save = useMutation({
    mutationFn: () => {
      const phone = normaliseNigerianPhone(form.phone)!;
      return saveMyProvider(user!.id, {
        kind: form.kind as ProviderKind,
        name: form.name,
        categories: form.categories,
        description: form.description,
        state: form.state,
        area: form.area,
        address: form.address,
        landmark: form.landmark,
        phone,
        whatsapp: form.whatsapp ? normaliseNigerianPhone(form.whatsapp) : null,
        brands: parseBrands(form.brands),
        openingHours: form.openingHours,
        yearsExperience: form.yearsExperience ? Number(form.yearsExperience) : null,
        mobileService: form.mobileService,
        emergency: form.emergency,
        photoUrls: form.photoUrls,
        cacNumber: form.cacNumber,
        documentPath: form.documentPath,
      }, record?.id);
    },
    onSuccess: (saved) => {
      queryClient.setQueryData(["services", "mine", user?.id], saved);
      queryClient.invalidateQueries({ queryKey: ["services", "providers"] });
      toast.success(saved.status === "approved" ? "Saved. Your listing is up to date." : "Saved. Our team will review your details.");
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  if (!loading && !user) return <Navigate to={loginPathFor(location.pathname)} replace />;

  const validate = () => {
    const next: Record<string, string> = {};
    if (!form.kind) next.kind = "Choose whether you're a business or an individual.";
    if (form.name.trim().length < 2) next.name = "Enter the name customers know you by.";
    if (form.categories.length === 0) next.categories = "Choose at least one service.";
    if (!form.state) next.state = "Choose your state.";
    if (form.area.trim().length < 2) next.area = "Enter your town or area, for example Ikeja.";
    if (form.kind === "business" && form.address.trim().length < 5) next.address = "Enter the workshop's address.";
    if (!normaliseNigerianPhone(form.phone)) next.phone = "Enter a Nigerian mobile number, for example 0803 123 4567.";
    if (form.whatsapp && !normaliseNigerianPhone(form.whatsapp)) next.whatsapp = "Enter a Nigerian mobile number, or leave this empty.";
    if (form.yearsExperience && !(Number(form.yearsExperience) >= 0 && Number(form.yearsExperience) <= 70)) next.yearsExperience = "Enter a number of years from 0 to 70.";
    if (form.kind === "business" && form.cacNumber && !isCacNumber(form.cacNumber)) next.cacNumber = "Enter the number as it appears on your certificate, for example RC 123456.";
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (photoBusy || docBusy) return;
    if (validate()) save.mutate();
    else toast.error("Check the highlighted details.");
  };

  const toggleCategory = (slug: string) => {
    const has = form.categories.includes(slug);
    if (!has && form.categories.length >= MAX_PROVIDER_CATEGORIES) {
      toast.error(`Choose up to ${MAX_PROVIDER_CATEGORIES} services.`);
      return;
    }
    set("categories", has ? form.categories.filter((item) => item !== slug) : [...form.categories, slug]);
  };

  const addPhotos = async (files: FileList | null) => {
    if (!files || !user) return;
    const room = MAX_PROVIDER_PHOTOS - form.photoUrls.length;
    const chosen = Array.from(files).filter((file) => file.type.startsWith("image/")).slice(0, room);
    if (files.length > room) toast.error(`You can add up to ${MAX_PROVIDER_PHOTOS} photos.`);
    setPhotoBusy(chosen.length);
    for (const file of chosen) {
      try {
        const url = await uploadProviderPhoto(user.id, await watermarkPhoto(file));
        setForm((current) => ({ ...current, photoUrls: [...current.photoUrls, url] }));
      } catch (error) {
        toast.error((error as Error).message);
      } finally {
        setPhotoBusy((count) => count - 1);
      }
    }
  };

  const removePhoto = (url: string) => {
    set("photoUrls", form.photoUrls.filter((item) => item !== url));
    // Files still on a saved listing are kept until the change is saved
    if (!record?.photoUrls.includes(url)) void removeProviderPhoto(url);
  };

  const addDocument = async (file: File | undefined) => {
    if (!file || !user) return;
    if (!["application/pdf", "image/jpeg", "image/png"].includes(file.type) || file.size > 5 * 1024 * 1024) {
      toast.error("Upload a PDF, JPEG or PNG of up to 5 MB.");
      return;
    }
    setDocBusy(true);
    try {
      set("documentPath", await uploadProviderDocument(user.id, file));
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setDocBusy(false);
    }
  };

  const fieldError = (key: string) => errors[key] ? <p className="mt-1 text-sm text-destructive">{errors[key]}</p> : null;
  const status = record ? STATUS_STYLE[record.status] : null;

  return (
    <div className="min-h-screen bg-background">
      <section className="bg-brand-dark text-primary-foreground">
        <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6 md:py-14">
          <p className="text-sm font-bold uppercase tracking-[0.2em] text-gold">Auto services</p>
          <h1 className="mt-3 text-3xl font-extrabold md:text-4xl">{record ? "Your service listing" : "List your auto service"}</h1>
          <p className="mt-3 text-primary-foreground/80">
            Free for workshops and individual mechanics, electricians, panel beaters, inspectors and more. Our team reviews every
            provider before they appear in the directory.
          </p>
        </div>
      </section>

      <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
        {(loading || mine.isLoading) && <div className="h-64 animate-pulse rounded-2xl bg-muted" />}

        {mine.error instanceof ServicesNotReadyError && (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed bg-card p-10 text-center">
            <Wrench className="h-10 w-10 text-muted-foreground" />
            <p className="text-lg font-semibold">Provider sign-up is opening soon.</p>
            <p className="text-muted-foreground">We're getting the auto services directory ready. Check back shortly.</p>
          </div>
        )}

        {record && status && (
          <div className={`mb-6 rounded-2xl border p-4 ${status.tone}`} role="status">
            <p className="flex items-center gap-2 font-bold"><status.icon className="h-5 w-5" />{status.title}</p>
            <p className="mt-1 text-sm text-muted-foreground">{PROVIDER_STATUS_TEXT[record.status]}</p>
            {record.adminNote && record.status !== "approved" && (
              <p className="mt-2 rounded-lg bg-card p-3 text-sm"><span className="font-semibold">Note from our team:</span> {record.adminNote}</p>
            )}
            {record.status === "approved" && (
              <Button asChild variant="outline" size="sm" className="mt-3">
                <Link to={`/services/provider/${record.id}`}><ExternalLink className="mr-2 h-4 w-4" />See your public page</Link>
              </Button>
            )}
            {record.status === "approved" && (
              <p className="mt-2 text-xs text-muted-foreground">Changing your name, type or CAC details sends your listing back for review.</p>
            )}
          </div>
        )}

        {user && !mine.isLoading && !(mine.error instanceof ServicesNotReadyError) && (
          <form onSubmit={onSubmit} className="space-y-6" noValidate>
            <fieldset className="rounded-2xl border bg-card p-5">
              <legend className="px-1 text-lg font-extrabold">Who you are</legend>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Business or individual">
                {([
                  ["business", "A business or workshop", "A registered business with a place customers can visit. Add your CAC number to get the Verified business badge."],
                  ["individual", "An individual", "You work for yourself, at a roadside spot, a shared workshop or at customers' homes."],
                ] as const).map(([value, title, text]) => (
                  <label key={value} className={`cursor-pointer rounded-xl border-2 p-4 ${form.kind === value ? "border-primary bg-primary/5" : "border-input"}`}>
                    <input type="radio" name="kind" value={value} className="sr-only" checked={form.kind === value} onChange={() => set("kind", value)} />
                    <span className="block font-bold">{title}</span>
                    <span className="mt-1 block text-sm text-muted-foreground">{text}</span>
                  </label>
                ))}
              </div>
              {fieldError("kind")}

              <div className="mt-4">
                <Label htmlFor="name">{form.kind === "individual" ? "Your name or trading name" : "Business name"} *</Label>
                <Input id="name" value={form.name} maxLength={80} onChange={(event) => set("name", event.target.value)} placeholder={form.kind === "individual" ? "Emeka the Mechanic" : "Allen Avenue Auto Clinic"} />
                {fieldError("name")}
              </div>
              <div className="mt-4">
                <Label htmlFor="description">About your service</Label>
                <Textarea id="description" rows={4} maxLength={1000} value={form.description} onChange={(event) => set("description", event.target.value)} placeholder="What you do best, the equipment you use, how you work with customers." />
              </div>
              <div className="mt-4">
                <Label htmlFor="years">Years of experience</Label>
                <Input id="years" type="number" inputMode="numeric" min={0} max={70} className="w-32" value={form.yearsExperience} onChange={(event) => set("yearsExperience", event.target.value)} />
                {fieldError("yearsExperience")}
              </div>
            </fieldset>

            <fieldset className="rounded-2xl border bg-card p-5">
              <legend className="px-1 text-lg font-extrabold">Services you offer *</legend>
              <p className="text-sm text-muted-foreground">Choose up to {MAX_PROVIDER_CATEGORIES}.</p>
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {SERVICE_CATEGORIES.map(({ slug, label, hint }) => {
                  const Icon = serviceIcon(slug);
                  const on = form.categories.includes(slug);
                  return (
                    <label key={slug} className={`flex cursor-pointer items-center gap-3 rounded-xl border-2 p-3 ${on ? "border-primary bg-primary/5" : "border-input"}`}>
                      <input type="checkbox" className="h-4 w-4 accent-primary" checked={on} onChange={() => toggleCategory(slug)} />
                      <Icon className="h-5 w-5 shrink-0 text-primary" />
                      <span className="min-w-0">
                        <span className="block font-semibold">{label}</span>
                        <span className="block text-xs text-muted-foreground">{hint}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
              {fieldError("categories")}
              <div className="mt-4">
                <Label htmlFor="brands">Car brands you work on</Label>
                <Input id="brands" value={form.brands} onChange={(event) => set("brands", event.target.value)} placeholder="Toyota, Lexus, Honda" />
                <p className="mt-1 text-xs text-muted-foreground">Separate with commas. Leave empty if you work on all brands.</p>
              </div>
              <div className="mt-4 flex flex-col gap-3">
                <label className="inline-flex items-center gap-2">
                  <input type="checkbox" className="h-4 w-4 accent-primary" checked={form.mobileService} onChange={(event) => set("mobileService", event.target.checked)} />
                  I come to customers (home, office or roadside)
                </label>
                <label className="inline-flex items-center gap-2">
                  <input type="checkbox" className="h-4 w-4 accent-primary" checked={form.emergency} onChange={(event) => set("emergency", event.target.checked)} />
                  I take emergency call-outs
                </label>
              </div>
            </fieldset>

            <fieldset className="rounded-2xl border bg-card p-5">
              <legend className="px-1 text-lg font-extrabold">Where and when</legend>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="state">State *</Label>
                  <select id="state" className={selectClass} value={form.state} onChange={(event) => set("state", event.target.value)}>
                    <option value="">Choose a state</option>
                    {NIGERIAN_STATES.map((name) => <option key={name} value={name}>{name === "FCT" ? "Abuja (FCT)" : name}</option>)}
                  </select>
                  {fieldError("state")}
                </div>
                <div>
                  <Label htmlFor="area">Town or area *</Label>
                  <Input id="area" value={form.area} maxLength={80} onChange={(event) => set("area", event.target.value)} placeholder="Ikeja" />
                  {fieldError("area")}
                </div>
              </div>
              <div className="mt-4">
                <Label htmlFor="address">Address{form.kind === "business" ? " *" : ""}</Label>
                <Input id="address" value={form.address} maxLength={200} onChange={(event) => set("address", event.target.value)} placeholder="12 Allen Avenue" />
                {form.kind === "individual" && <p className="mt-1 text-xs text-muted-foreground">Optional. Leave empty if you don't have a fixed place.</p>}
                {fieldError("address")}
              </div>
              <div className="mt-4">
                <Label htmlFor="landmark">Landmark</Label>
                <Input id="landmark" value={form.landmark} maxLength={120} onChange={(event) => set("landmark", event.target.value)} placeholder="Opposite First Bank, beside the filling station" />
              </div>
              <div className="mt-4">
                <Label htmlFor="hours">Opening hours</Label>
                <Input id="hours" value={form.openingHours} maxLength={120} onChange={(event) => set("openingHours", event.target.value)} placeholder="Mon–Sat 8am–6pm" />
              </div>
            </fieldset>

            <fieldset className="rounded-2xl border bg-card p-5">
              <legend className="px-1 text-lg font-extrabold">How customers reach you</legend>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="phone">Phone number *</Label>
                  <Input id="phone" type="tel" inputMode="tel" value={form.phone} onChange={(event) => set("phone", event.target.value)} placeholder="0803 123 4567" />
                  {fieldError("phone")}
                </div>
                <div>
                  <Label htmlFor="whatsapp">WhatsApp number</Label>
                  <Input id="whatsapp" type="tel" inputMode="tel" value={form.whatsapp} onChange={(event) => set("whatsapp", event.target.value)} placeholder="Leave empty if the same" />
                  {fieldError("whatsapp")}
                </div>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">Your phone number is shown on your public page so customers can call you.</p>
            </fieldset>

            <fieldset className="rounded-2xl border bg-card p-5">
              <legend className="px-1 text-lg font-extrabold">Photos</legend>
              <p className="text-sm text-muted-foreground">
                Up to {MAX_PROVIDER_PHOTOS} photos of your workshop, tools or past work. The first one shows in the directory. Each gets
                the Motorcars.ng mark.
              </p>
              <ul className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
                {form.photoUrls.map((url, index) => (
                  <li key={url} className="relative aspect-square overflow-hidden rounded-lg border">
                    <img src={url} alt={`Photo ${index + 1}`} className="h-full w-full object-cover" />
                    <button type="button" onClick={() => removePhoto(url)} aria-label={`Remove photo ${index + 1}`} className="absolute right-1 top-1 rounded-full bg-black/60 p-1 text-white">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
                {Array.from({ length: photoBusy }, (_, index) => (
                  <li key={`busy-${index}`} className="flex aspect-square items-center justify-center rounded-lg border bg-muted"><Loader2 className="h-5 w-5 animate-spin" /></li>
                ))}
                {form.photoUrls.length + photoBusy < MAX_PROVIDER_PHOTOS && (
                  <li>
                    <label className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed text-sm text-muted-foreground hover:border-primary">
                      <ImagePlus className="h-6 w-6" />Add
                      <input type="file" accept="image/*" multiple className="sr-only" onChange={(event) => { void addPhotos(event.target.files); event.target.value = ""; }} />
                    </label>
                  </li>
                )}
              </ul>
            </fieldset>

            {form.kind === "business" && (
              <fieldset className="rounded-2xl border bg-card p-5">
                <legend className="px-1 text-lg font-extrabold">Verified business badge</legend>
                <p className="text-sm text-muted-foreground">
                  Optional. Add your CAC number and certificate and our team will check them. Only you and our team can see them.
                </p>
                <div className="mt-4">
                  <Label htmlFor="cac">CAC number</Label>
                  <Input id="cac" value={form.cacNumber} onChange={(event) => set("cacNumber", event.target.value)} placeholder="RC 123456" className="sm:w-60" />
                  {fieldError("cacNumber")}
                </div>
                <div className="mt-4">
                  <Label htmlFor="cert">CAC certificate (PDF, JPEG or PNG, up to 5 MB)</Label>
                  {form.documentPath ? (
                    <p className="mt-1 flex items-center gap-2 text-sm">
                      <FileText className="h-4 w-4 text-primary" />Certificate uploaded
                      <Button type="button" variant="ghost" size="sm" onClick={() => set("documentPath", null)}>Replace</Button>
                    </p>
                  ) : (
                    <Input id="cert" type="file" accept="application/pdf,image/jpeg,image/png" disabled={docBusy} onChange={(event) => void addDocument(event.target.files?.[0])} />
                  )}
                  {docBusy && <p className="mt-1 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Uploading…</p>}
                </div>
              </fieldset>
            )}

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Button type="submit" size="lg" disabled={save.isPending || photoBusy > 0 || docBusy}>
                {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {photoBusy > 0 ? "Adding photos…" : record ? "Save changes" : "Submit for review"}
              </Button>
              <p className="text-xs text-muted-foreground">
                By listing you agree to our <Link to="/terms" className="underline">terms</Link>. Listing is free.
              </p>
            </div>
          </form>
        )}
      </div>
      <Footer />
    </div>
  );
};

export default ServiceProviderRegister;
