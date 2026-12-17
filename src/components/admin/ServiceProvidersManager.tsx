import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, Ban, CheckCircle, ExternalLink, FileText, RefreshCw, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { formatDate } from "@/lib/format";
import { providerPlace, serviceLabel, type ProviderStatus } from "@/lib/services";
import {
  ServicesNotReadyError, adminListProviders, adminReviewProvider, providerDocumentUrl, type ProviderRecord,
} from "@/services/serviceProviders";

const TABS: { status: ProviderStatus; label: string }[] = [
  { status: "pending", label: "Waiting for review" },
  { status: "approved", label: "Listed" },
  { status: "rejected", label: "Not approved" },
  { status: "suspended", label: "Suspended" },
];

const ProviderReview = ({ provider }: { provider: ProviderRecord }) => {
  const queryClient = useQueryClient();
  const [note, setNote] = useState(provider.adminNote ?? "");
  const review = useMutation({
    mutationFn: (change: Parameters<typeof adminReviewProvider>[1]) => adminReviewProvider(provider.id, change),
    onSuccess: () => {
      toast.success("Saved");
      queryClient.invalidateQueries({ queryKey: ["admin", "service-providers"] });
      queryClient.invalidateQueries({ queryKey: ["services"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const openDocument = async () => {
    try {
      window.open(await providerDocumentUrl(provider.documentPath!), "_blank", "noopener");
    } catch (error) {
      toast.error((error as Error).message);
    }
  };

  return (
    <li className="rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-lg font-bold">{provider.name}</p>
          <p className="text-sm text-muted-foreground">
            {provider.kind === "business" ? "Business" : "Individual"} · {providerPlace(provider)} · registered {formatDate(provider.createdAt)}
          </p>
        </div>
        {provider.status === "approved" && (
          <Button asChild variant="outline" size="sm">
            <Link to={`/services/provider/${provider.id}`} target="_blank"><ExternalLink className="mr-2 h-4 w-4" />Public page</Link>
          </Button>
        )}
      </div>
      <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        <div><dt className="inline font-semibold">Services: </dt><dd className="inline">{provider.categories.map(serviceLabel).join(", ")}</dd></div>
        <div><dt className="inline font-semibold">Phone: </dt><dd className="inline">{provider.phone}{provider.whatsapp ? ` · WhatsApp ${provider.whatsapp}` : ""}</dd></div>
        {provider.address && <div><dt className="inline font-semibold">Address: </dt><dd className="inline">{provider.address}{provider.landmark ? ` (${provider.landmark})` : ""}</dd></div>}
        {provider.kind === "business" && (
          <div><dt className="inline font-semibold">CAC: </dt><dd className="inline">{provider.cacNumber ?? "not given"}</dd></div>
        )}
      </dl>
      {provider.description && <p className="mt-2 line-clamp-3 text-sm text-muted-foreground">{provider.description}</p>}
      {provider.photoUrls.length > 0 && (
        <div className="mt-3 flex gap-2 overflow-x-auto">
          {provider.photoUrls.map((url) => (
            <a key={url} href={url} target="_blank" rel="noopener noreferrer"><img src={url} alt="" className="h-16 w-24 shrink-0 rounded-md object-cover" /></a>
          ))}
        </div>
      )}
      {provider.documentPath && (
        <Button variant="link" size="sm" className="mt-1 px-0" onClick={() => void openDocument()}>
          <FileText className="mr-1 h-4 w-4" />Open CAC certificate
        </Button>
      )}
      <Textarea className="mt-3" rows={2} maxLength={500} placeholder="Note to the provider (shown to them when not approved)" value={note} onChange={(event) => setNote(event.target.value)} />
      <div className="mt-3 flex flex-wrap gap-2">
        {provider.status !== "approved" && (
          <Button size="sm" disabled={review.isPending} onClick={() => review.mutate({ status: "approved", adminNote: note })}>
            <CheckCircle className="mr-2 h-4 w-4" />Approve
          </Button>
        )}
        {provider.kind === "business" && provider.status === "approved" && (
          <Button size="sm" variant={provider.verifiedBusiness ? "outline" : "default"} disabled={review.isPending || (!provider.verifiedBusiness && !provider.cacNumber)}
            title={!provider.cacNumber ? "No CAC number given" : undefined}
            onClick={() => review.mutate({ verifiedBusiness: !provider.verifiedBusiness })}>
            <BadgeCheck className="mr-2 h-4 w-4" />{provider.verifiedBusiness ? "Remove Verified business" : "Mark CAC checked (Verified business)"}
          </Button>
        )}
        {provider.status === "pending" && (
          <Button size="sm" variant="outline" disabled={review.isPending || !note.trim()} title={!note.trim() ? "Write a note saying what to fix" : undefined}
            onClick={() => review.mutate({ status: "rejected", adminNote: note })}>
            <XCircle className="mr-2 h-4 w-4" />Not approved
          </Button>
        )}
        {provider.status === "approved" && (
          <Button size="sm" variant="destructive" disabled={review.isPending} onClick={() => review.mutate({ status: "suspended", adminNote: note, verifiedBusiness: false })}>
            <Ban className="mr-2 h-4 w-4" />Suspend
          </Button>
        )}
      </div>
    </li>
  );
};

export const ServiceProvidersManager = () => {
  const [status, setStatus] = useState<ProviderStatus>("pending");
  const query = useQuery({
    queryKey: ["admin", "service-providers", status],
    queryFn: () => adminListProviders(status),
    retry: (count, error) => !(error instanceof ServicesNotReadyError) && count < 1,
  });

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle>Auto service providers</CardTitle>
        <Button variant="outline" size="sm" onClick={() => query.refetch()}><RefreshCw className="mr-2 h-4 w-4" />Refresh</Button>
      </CardHeader>
      <CardContent>
        <div className="flex flex-wrap gap-2">
          {TABS.map((tab) => (
            <Button key={tab.status} size="sm" variant={status === tab.status ? "default" : "outline"} onClick={() => setStatus(tab.status)}>{tab.label}</Button>
          ))}
        </div>
        <div className="mt-4">
          {query.isLoading && <div className="h-32 animate-pulse rounded-xl bg-muted" />}
          {query.error instanceof ServicesNotReadyError && (
            <p className="text-muted-foreground">Run supabase/migrations/20261116120000_service_providers.sql to switch the directory on.</p>
          )}
          {query.isError && !(query.error instanceof ServicesNotReadyError) && <p className="text-destructive">{(query.error as Error).message}</p>}
          {query.data && query.data.length === 0 && <p className="text-muted-foreground">No providers here.</p>}
          {query.data && query.data.length > 0 && (
            <ul className="space-y-3">{query.data.map((provider) => <ProviderReview key={provider.id} provider={provider} />)}</ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
};
