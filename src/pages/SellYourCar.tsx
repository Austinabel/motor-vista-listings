import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Check, Car, Star, Crown } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";
import { ManualPaymentDetails } from "@/components/ManualPaymentDetails";
import { useDealer } from "@/contexts/DealerContext";
import { DealerRegistrationBanner } from "@/components/DealerRegistrationBanner";
import { useAuth } from "@/contexts/AuthContext";
import { useFeatureMode } from "@/hooks/useFeatureMode";
import { normaliseVin } from "@/lib/inventory";
import { vinError } from "@/services/inventory";

import { usePageMeta } from "@/hooks/usePageMeta";
import { MediaPicker, type MediaKind, type PickedPhoto, type PickedVideo } from "@/components/listing/MediaPicker";
import { MAX_LISTING_PHOTOS } from "@/lib/media";
const SellYourCar = () => {
  usePageMeta({ title: "Sell your car", description: "List your car on Motorcars with photos and your price. Buyers contact you directly." });
  const navigate = useNavigate();
  const { user } = useAuth();
  const { dealerInfo, isDealer, loading: dealerLoading, refetchDealerInfo } = useDealer();

  // UI / form state
  const [selectedPlan, setSelectedPlan] = useState("free");
  const [loading, setLoading] = useState(false);
  const oioMode = useFeatureMode("oio");
  const oioLive = oioMode === "motorcars" || oioMode === "moatwave";
  const [vin, setVin] = useState("");
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [video, setVideo] = useState<PickedVideo | null>(null);
  const [mediaBusy, setMediaBusy] = useState(false);
  // A listing shows either photos or a video; the seller must choose one and add it
  const [mediaKind, setMediaKind] = useState<MediaKind | null>(null);
  const [step, setStep] = useState<'form' | 'payment' | 'success'>('form');
  const [newListing, setNewListing] = useState<any>(null);
  const [listingPlansEnabled, setListingPlansEnabled] = useState(false);
  const [canCreateFreeListing, setCanCreateFreeListing] = useState(true);
  const [userProfile, setUserProfile] = useState<any>(null);

  const [formData, setFormData] = useState({
    make: "",
    model: "",
    year: "",
    mileage: "",
    price: "",
    condition: "",
    fuelType: "",
    transmission: "",
    color: "",
    state: "",
    area: "",
    location: "",
    description: "",
    features: [] as string[],
  });

  const carMakes = [
    "Acura","Audi","Bestune","BMW","Brilliance","Buick","Cadillac",
    "Changan","Chevrolet","Chrysler","Daihatsu","Dodge","Ford","GAC",
    "GMC","Honda","Hyundai","Infiniti","IVM","Jeep","Kia","Land Rover",
    "Lexus","Lincoln","Mazda","Mercedes-Benz","Mini","Mitsubishi",
    "Nissan","Opel","Peugeot","Pontiac","Porsche","Renault","Rover",
    "Saturn","Scion","Subaru","Suzuki","Toyota","Volkswagen","Volvo","Others"
  ];

  const carModels: { [key: string]: string[] } = {
    "Toyota": ["Camry","Corolla","RAV4","Highlander","Prius","Sienna","Tacoma","Tundra","4Runner","Yaris","Avalon","Venza","Others"],
    "Honda": ["Accord","Civic","CR-V","Pilot","Odyssey","Fit","HR-V","Passport","Ridgeline","Insight","Others"],
    "Mercedes-Benz": ["C-Class","E-Class","S-Class","GLC","GLE","GLS","A-Class","CLA","GLA","ML-Class","G-Class","Others"],
    "BMW": ["3 Series","5 Series","7 Series","X3","X5","X7","i3","i8","Z4","X1","2 Series","Others"],
    "Audi": ["A3","A4","A6","A8","Q3","Q5","Q7","Q8","TT","R8","Others"],
    "Lexus": ["ES","IS","LS","RX","GX","LX","NX","UX","LC","RC","Others"],
    "Nissan": ["Altima","Sentra","Rogue","Pathfinder","Murano","Frontier","Titan","Armada","Versa","Maxima","Others"],
    "Hyundai": ["Elantra","Sonata","Santa Fe","Tucson","Accent","Genesis","Veloster","Palisade","Kona","Others"],
    "Ford": ["F-150","Mustang","Explorer","Escape","Focus","Fusion","Edge","Expedition","Ranger","Bronco","Others"],
    "Volkswagen": ["Jetta","Passat","Golf","Tiguan","Atlas","Arteon","Beetle","Touareg","Others"],
    "Kia": ["Optima","Forte","Sorento","Sportage","Soul","Stinger","Telluride","Rio","Sedona","Others"],
    "Chevrolet": ["Silverado","Malibu","Equinox","Traverse","Camaro","Corvette","Tahoe","Suburban","Others"],
    "Acura": ["TLX","ILX","RDX","MDX","NSX","Others"],
    "Infiniti": ["Q50","Q60","QX50","QX60","QX80","Others"],
    "Jeep": ["Wrangler","Grand Cherokee","Cherokee","Compass","Renegade","Gladiator","Others"],
    "Land Rover": ["Range Rover","Discovery","Defender","Evoque","Velar","Others"],
    "Mazda": ["Mazda3","Mazda6","CX-3","CX-5","CX-9","MX-5 Miata","Others"],
    "Mitsubishi": ["Outlander","Eclipse Cross","Mirage","Pajero","Lancer","Others"],
    "Subaru": ["Outback","Forester","Impreza","Legacy","Ascent","Crosstrek","WRX","Others"],
    "Peugeot": ["208","308","508","2008","3008","5008","Others"],
    "Porsche": ["911","Cayenne","Macan","Panamera","Taycan","Others"],
    "Volvo": ["XC90","XC60","XC40","S60","S90","V60","Others"],
    "Others": ["Other Model"]
  };

  const stateAreas: { [key: string]: string[] } = {
    'Abia': ['Aba','Umuahia','Arochukwu','Ohafia','Bende'],
    'Adamawa': ['Yola','Mubi','Numan','Jimeta','Ganye'],
    'Akwa Ibom': ['Uyo','Eket','Ikot Ekpene','Oron','Abak'],
    'Anambra': ['Awka','Onitsha','Nnewi','Ekwulobia','Agulu'],
    'Bauchi': ['Bauchi','Azare','Misau','Jama\'are','Katagum'],
    'Bayelsa': ['Yenagoa','Brass','Sagbama','Nembe','Ogbia'],
    'Benue': ['Makurdi','Gboko','Otukpo','Katsina-Ala','Vandeikya'],
    'Borno': ['Maiduguri','Biu','Bama','Dikwa','Gubio'],
    'Cross River': ['Calabar','Ugep','Obudu','Ogoja','Ikom'],
    'Delta': ['Asaba','Warri','Sapele','Ughelli','Agbor'],
    'Ebonyi': ['Abakaliki','Afikpo','Onueke','Ezza','Ikwo'],
    'Edo': ['Benin City','Auchi','Ekpoma','Uromi','Igarra'],
    'Ekiti': ['Ado-Ekiti','Ikere','Oye','Ijero','Ikole'],
    'Enugu': ['Enugu','Nsukka','Oji River','Agbani','Awgu'],
    'FCT': ['Abuja','Gwagwalada','Kuje','Kwali','Bwari'],
    'Gombe': ['Gombe','Billiri','Kaltungo','Dukku','Bajoga'],
    'Imo': ['Owerri','Orlu','Okigwe','Mbaise','Ngor Okpala'],
    'Jigawa': ['Dutse','Hadejia','Kazaure','Ringim','Birnin Kudu'],
    'Kaduna': ['Kaduna','Zaria','Kafanchan','Kagoro','Saminaka'],
    'Kano': ['Kano','Wudil','Gwarzo','Rano','Karaye'],
    'Katsina': ['Katsina','Daura','Funtua','Malumfashi','Dutsin-Ma'],
    'Kebbi': ['Birnin Kebbi','Argungu','Yauri','Zuru','Bagudo'],
    'Kogi': ['Lokoja','Okene','Kabba','Anyigba','Idah'],
    'Kwara': ['Ilorin','Offa','Omu-Aran','Lafiagi','Esie'],
    'Lagos': ['Lagos Island','Ikeja','Surulere','Yaba','Victoria Island','Ikoyi','Lekki','Ajah','Alaba','Mushin'],
    'Nasarawa': ['Lafia','Keffi','Akwanga','Nasarawa','Doma'],
    'Niger': ['Minna','Bida','Kontagora','Suleja','New Bussa'],
    'Ogun': ['Abeokuta','Sagamu','Ijebu Ode','Ota','Ilaro'],
    'Ondo': ['Akure','Ondo','Owo','Ikare','Okitipupa'],
    'Osun': ['Osogbo','Ile-Ife','Ilesa','Ede','Iwo'],
    'Oyo': ['Ibadan','Ogbomoso','Oyo','Iseyin','Saki'],
    'Plateau': ['Jos','Bukuru','Pankshin','Shendam','Mangu'],
    'Rivers': ['Port Harcourt','Obio-Akpor','Okrika','Bonny','Degema'],
    'Sokoto': ['Sokoto','Tambuwal','Gwadabawa','Bodinga','Yabo'],
    'Taraba': ['Jalingo','Wukari','Bali','Gembu','Serti'],
    'Yobe': ['Damaturu','Potiskum','Gashua','Nguru','Geidam'],
    'Zamfara': ['Gusau','Kaura Namoda','Talata Mafara','Bukkuyum','Anka']
  };

  const pricingPlans = [
    {
      id: "free",
      name: "Free Listing",
      price: "Free",
      duration: "30 days",
      listingPrice: 0,
      features: ["Listed in search for 30 days","Up to 30 photos or a 1-minute video","Buyers contact you directly"],
      icon: Car,
      color: "bg-muted border-border"
    },
    {
      id: "standard",
      name: "Standard Listing",
      price: "₦7,500",
      duration: "60 days",
      listingPrice: 7500,
      features: ["Listed for 60 days","Up to 30 photos or a 1-minute video","Priority email support"],
      icon: Star,
      color: "bg-accent/60 border-primary/30"
    },
    {
      id: "featured",
      name: "Featured Listing",
      price: "₦35,000",
      duration: "90 days",
      listingPrice: 35000,
      features: ["Listed for 90 days","Up to 30 photos or a 1-minute video","Featured badge","Eligible for homepage featured placement","Priority email support"],
      icon: Crown,
      color: "bg-accent/50 border-gold/50"
    }
  ];

  const carFeatures = [
    "Air Conditioning","Power Steering","Central Locking","Electric Windows",
    "ABS","Airbags","Alloy Wheels","Bluetooth","GPS Navigation","Sunroof",
    "Leather Seats","Parking Sensors","Reverse Camera","Cruise Control"
  ];

  useEffect(() => {
    const checkListingPlansStatus = async () => {
      const { data, error } = await supabase
        .from('app_settings')
        .select('value')
        .eq('key', 'listing_plans_enabled')
        .single();

      if (!error && data) {
        setListingPlansEnabled(data.value === 'true' || data.value === true);
      }
    };

    const checkUserLimits = async () => {
      if (!user) return;

      // Check if user can create free listing
      const { data: canCreate, error: canCreateError } = await supabase
        .rpc('can_create_free_listing', { user_id: user.id });

      if (!canCreateError) {
        setCanCreateFreeListing(canCreate);
      }

      // Get user profile for regular users
      if (!isDealer) {
        const { data: profile, error: profileError } = await supabase
          .from('profiles')
          .select('monthly_listings_used, monthly_listings_reset_date')
          .eq('id', user.id)
          .single();

        if (!profileError && profile) {
          setUserProfile(profile);
        }
      }
    };

    checkListingPlansStatus();
    if (user) {
      checkUserLimits();
    }
  }, [user, isDealer]);

  const handleMakeChange = (value: string) => {
    setFormData(prev => ({ ...prev, make: value, model: "" }));
  };

  const handleFeatureChange = (feature: string, checked: boolean) => {
    if (checked) {
      setFormData(prev => ({ ...prev, features: [...prev.features, feature] }));
    } else {
      setFormData(prev => ({ ...prev, features: prev.features.filter(f => f !== feature) }));
    }
  };

  // Columns missing until the listing-media migration is applied: the write is retried without them
  const missingColumn = (error: { code?: string } | null) => error?.code === "PGRST204" || error?.code === "42703";

  const publicUrl = (path: string) => supabase.storage.from("car-listing-images").getPublicUrl(path).data.publicUrl;

  /** Uploads the watermarked photos in the seller's order; the URLs keep that order (the first is primary). */
  const uploadPhotos = async (listingId: string, userId: string): Promise<string[]> => {
    const urls: string[] = [];
    for (const [index, photo] of photos.entries()) {
      const path = `${userId}/${listingId}/${Date.now()}-${index}.jpg`;
      const { error } = await supabase.storage.from("car-listing-images").upload(path, photo.blob, { contentType: "image/jpeg" });
      if (error) {
        console.error("Photo upload failed:", error);
        toast.error(`Photo ${index + 1} couldn't be uploaded.`);
        continue;
      }
      urls.push(publicUrl(path));
    }
    return urls;
  };

  /** Uploads the watermarked video and its cover picture before the listing is saved. */
  const uploadVideo = async (userId: string) => {
    if (mediaKind !== "video" || !video) return null;
    const id = crypto.randomUUID();
    const extension = video.blob.type.includes("mp4") ? "mp4" : "webm";
    const videoPath = `${userId}/videos/${id}.${extension}`;
    const posterPath = `${userId}/videos/${id}.jpg`;
    const [videoUpload, posterUpload] = await Promise.all([
      supabase.storage.from("car-listing-images").upload(videoPath, video.blob, { contentType: video.blob.type }),
      supabase.storage.from("car-listing-images").upload(posterPath, video.poster, { contentType: "image/jpeg" }),
    ]);
    if (videoUpload.error) {
      console.error("Video upload failed:", videoUpload.error);
      return null;
    }
    return {
      video_url: publicUrl(videoPath),
      video_poster_url: posterUpload.error ? null : publicUrl(posterPath),
      video_seconds: video.seconds,
    };
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mediaBusy) {
      toast.error("Wait until your photos and video are ready.");
      return;
    }
    setLoading(true);

    try {
      // Auth check
      if (!user) {
        toast.error("Please log in to list your car");
        navigate("/login");
        setLoading(false);
        return;
      }

      // Check free listing limits
      if (!listingPlansEnabled || selectedPlan === 'free') {
        if (!canCreateFreeListing) {
          if (isDealer && dealerInfo) {
            toast.error("You have used all 20 free listings. Please select a paid listing plan to continue.");
          } else {
            toast.error("You have used all 5 free listings this month. Please wait until next month or select a paid listing plan.");
          }
          setLoading(false);
          return;
        }
      }

      // Basic validation
      if (!formData.make || !formData.model || !formData.year || !formData.price || !formData.condition || !formData.state || !formData.area) {
        toast.error("Please fill in all required fields");
        setLoading(false);
        return;
      }

      if (!mediaKind) {
        toast.error("Choose whether to show this car with photos or with a video.");
        setLoading(false);
        return;
      }
      if (mediaKind === "photos" && photos.length === 0) {
        toast.error("Add at least one photo of the car.");
        setLoading(false);
        return;
      }
      if (mediaKind === "video" && !video) {
        toast.error("Add a video of the car, up to 1 minute.");
        setLoading(false);
        return;
      }

      // Compose location if not manually set
      const location = `${formData.area}, ${formData.state}`;

      const selectedPlanDetails = pricingPlans.find(p => p.id === selectedPlan);
      const durationInDays = listingPlansEnabled ? (selectedPlan === "free" ? 30 : selectedPlan === "standard" ? 60 : 90) : 30;
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + durationInDays);

      const listingStatus = (!listingPlansEnabled || selectedPlan === 'free') ? 'pending_review' : 'pending_payment';

      // Check if this is a free listing to increment count
      const isFreeListing = (!listingPlansEnabled || selectedPlan === 'free');

      // Open Inventory: the VIN is sent only when that feature is live (the column exists from its migration)
      const cleanVin = oioLive && vin.trim() ? normaliseVin(vin) : null;
      if (oioLive && vin.trim() && !cleanVin) {
        toast.error("Check the VIN: it has 17 letters and numbers, and never contains I, O or Q.");
        setLoading(false);
        return;
      }

      // 1) The video goes up first, so the listing is saved with it
      const videoFields = await uploadVideo(user.id);
      if (mediaKind === "video" && !videoFields) {
        toast.error("The video couldn't be uploaded. Check your connection and try again.");
        setLoading(false);
        return;
      }

      // 2) Insert the car listing WITHOUT photos (we need listing.id for file paths)
      const listingRow = {
          user_id: user.id,
          make: formData.make,
          model: formData.model,
          year: formData.year,
          mileage: formData.mileage || null,
          price: parseFloat(String(formData.price)),
          condition: formData.condition,
          fuel_type: formData.fuelType || null,
          transmission: formData.transmission || null,
          color: formData.color || null,
          location: location,
          description: formData.description || null,
          features: formData.features,
          listing_plan: listingPlansEnabled ? selectedPlan : 'free',
          listing_price: listingPlansEnabled ? (selectedPlanDetails?.listingPrice || 0) : 0,
          listing_duration: durationInDays,
          expires_at: expiresAt.toISOString(),
          status: listingStatus,
          ...(cleanVin ? { vin: cleanVin } : {}),
      };
      const insertListing = (row: typeof listingRow & Partial<NonNullable<typeof videoFields>>) =>
        supabase.from('car_listings').insert(row).select().single();
      const { data: createdListing, error: listingError } = await insertListing({ ...listingRow, ...(videoFields ?? {}) });
      if (videoFields && missingColumn(listingError)) {
        toast.error("Video listings aren't switched on yet. Choose photos for now.");
        setLoading(false);
        return;
      }

      if (listingError || !createdListing) {
        console.error('Listing insert error:', listingError);
        toast.error(cleanVin && listingError?.code === "23505" ? vinError(listingError.message, listingError.code) : "Failed to create listing. Please try again.");
        setLoading(false);
        return;
      }

      // 3) Upload the photos and save them in the seller's order; the first is the primary photo
      // A video listing keeps the video's cover picture as its photo, so search results show the car
      const coverOnly = mediaKind === "video" && videoFields?.video_poster_url ? [videoFields.video_poster_url] : [];
      if (mediaKind === "photos" || coverOnly.length > 0) {
        const uploadedUrls = mediaKind === "photos" ? await uploadPhotos(createdListing.id, user.id) : coverOnly;

        if (uploadedUrls.length > 0) {
          const imageRecords = uploadedUrls.map((url, index) => ({
            listing_id: createdListing.id,
            image_url: url,
            is_primary: index === 0,
            position: index,
          }));

          let { error: imageInsertError } = await supabase.from('car_listing_images').insert(imageRecords);
          if (missingColumn(imageInsertError)) {
            ({ error: imageInsertError } = await supabase
              .from('car_listing_images')
              .insert(imageRecords.map(({ position: _position, ...record }) => record)));
          }

          if (imageInsertError) {
            console.error('Error saving images to database:', imageInsertError);
            toast.error('Failed to attach images to the listing');
          }
        }
      }

      // 4) Free listing counters are incremented by the count_free_listing database trigger

      // Success: either go to payment or finish
      if (!listingPlansEnabled || selectedPlan === "free") {
        // Refetch info to update listing counts
        if (isFreeListing) {
          if (dealerInfo && isDealer) {
            await refetchDealerInfo();
          }
          // Refresh user limits check
          const { data: canCreate } = await supabase
            .rpc('can_create_free_listing', { user_id: user.id });
          setCanCreateFreeListing(canCreate);
        }
        toast.success("Your car listing has been submitted for review!");
        navigate("/");
      } else {
        setNewListing(createdListing);
        setStep('payment');
        toast.info(`Your ${selectedPlanDetails?.name} listing has been created. Proceed to payment.`);
      }
    } catch (err) {
      console.error('Error creating listing:', err);
      toast.error("An unexpected error occurred. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  // Payment and success UX
  if (step === 'payment' && newListing) {
    const planDetails = pricingPlans.find(p => p.id === newListing.listing_plan);
    return (
      <div className="min-h-screen bg-background py-8 flex items-center justify-center px-4">
        <ManualPaymentDetails
          listingId={newListing.id}
          planName={planDetails?.name || 'Listing'}
          price={planDetails?.listingPrice || 0}
          onPaymentSubmitted={() => setStep('success')}
        />
      </div>
    );
  }

  if (step === 'success') {
    return (
      <div className="min-h-screen bg-background py-8 flex items-center justify-center px-4">
        <Card className="w-full max-w-md text-center animate-fade-in">
          <CardHeader>
            <CardTitle>Success!</CardTitle>
            <CardDescription>Your payment information has been submitted.</CardDescription>
          </CardHeader>
          <CardContent>
            <p>Your listing is now under review and will be activated once payment is confirmed. Thank you!</p>
          </CardContent>
          <CardFooter>
            <Button className="w-full bg-primary hover:bg-primary/90" onClick={() => navigate('/')}>Back to Home</Button>
          </CardFooter>
        </Card>
      </div>
    );
  }

  // Show loading state while checking dealer status
  if (dealerLoading) {
    return (
      <div className="min-h-screen bg-background py-8 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-32 w-32 border-b-2 border-primary mx-auto"></div>
          <p className="mt-4 text-muted-foreground">Loading...</p>
        </div>
      </div>
    );
  }

  // Show monthly limit info for regular users
  const renderUserLimitInfo = () => {
    if (isDealer || !user) return null;

    const usedListings = userProfile?.monthly_listings_used || 0;
    const remainingListings = 5 - usedListings;

    return (
      <div className="mb-6 p-4 bg-accent/60 border border-primary/20 rounded-lg">
        <h3 className="font-semibold text-primary mb-2">Monthly Free Listings</h3>
        <p className="text-primary text-sm">
          You have <span className="font-semibold">{remainingListings} free listings</span> remaining this month.
          {remainingListings === 0 && " You can select a paid plan to list more cars."}
        </p>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-background py-8">
      <div className="container mx-auto px-4 max-w-6xl">
        <div className="text-center mb-8">
          <h1 className="text-4xl font-bold mb-4">Sell Your Car</h1>
          <p className="text-muted-foreground text-lg">List your car with photos and your price. Buyers contact you directly.</p>
        </div>

        {user && (!isDealer || dealerInfo?.status !== 'verified') && (
          <DealerRegistrationBanner dealerStatus={dealerInfo?.status || null} />
        )}

        {/* Show monthly limit info for regular users */}
        {user && !isDealer && renderUserLimitInfo()}

        {/* Show remaining free listings for verified dealers */}
        {user && isDealer && dealerInfo?.status === 'verified' && (
          <div className="mb-8 p-4 bg-accent/60 rounded-lg border border-primary/20">
            <h3 className="text-lg font-semibold text-primary mb-2">Free Listings Status</h3>
            <p className="text-primary">
              You have used {dealerInfo.free_listings_used || 0} out of 20 free listings.
              {(20 - (dealerInfo.free_listings_used || 0)) > 0 ? 
                ` ${20 - (dealerInfo.free_listings_used || 0)} free listings remaining.` :
                ' You have used all free listings. Please select a paid plan for new listings.'
              }
            </p>
          </div>
        )}

        <div className={`grid grid-cols-1 ${listingPlansEnabled ? 'lg:grid-cols-3' : ''} gap-8`}>
          {listingPlansEnabled && (
            <div className="lg:col-span-1">
              <Card>
                <CardHeader>
                  <CardTitle>Choose Your Plan</CardTitle>
                </CardHeader>
                <CardContent>
                  <RadioGroup value={selectedPlan} onValueChange={setSelectedPlan}>
                    {pricingPlans.map((plan) => {
                      // Disable free plan if user has reached their limit
                      const isFreeDisabled = plan.id === 'free' && !canCreateFreeListing;
                      
                      return (
                        <div key={plan.id} className={`p-4 rounded-lg border-2 ${plan.color} ${selectedPlan === plan.id ? 'ring-2 ring-ring' : ''} ${isFreeDisabled ? 'opacity-50' : ''}`}>
                          <div className="flex items-center space-x-2 mb-3">
                            <RadioGroupItem 
                              value={plan.id} 
                              id={plan.id} 
                              disabled={isFreeDisabled}
                            />
                            <plan.icon className="h-5 w-5" />
                            <Label htmlFor={plan.id} className="font-semibold">
                              {plan.name}
                              {isFreeDisabled && (
                                <span className="text-destructive text-sm ml-2">
                                  ({isDealer ? 'All 20 free listings used' : 'Monthly limit reached'})
                                </span>
                              )}
                            </Label>
                          </div>
                        <div className="ml-6">
                          <div className="text-2xl font-bold text-primary mb-1">{plan.price}</div>
                          <div className="text-sm text-muted-foreground mb-3">Valid for {plan.duration}</div>
                          <ul className="space-y-1">
                            {plan.features.map((feature, index) => (
                              <li key={index} className="flex items-center text-sm">
                                <Check className="h-3 w-3 text-primary mr-2" />
                                {feature}
                              </li>
                            ))}
                          </ul>
                        </div>
                        </div>
                      );
                    })}
                  </RadioGroup>
                </CardContent>
              </Card>
            </div>
          )}

          <div className={listingPlansEnabled ? 'lg:col-span-2' : ''}>
            <Card>
              <CardHeader>
                <CardTitle>Car Details</CardTitle>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleSubmit} className="space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <Label htmlFor="make">Make *</Label>
                      <Select value={formData.make} onValueChange={handleMakeChange}>
                        <SelectTrigger>
                          <SelectValue placeholder="Select make" />
                        </SelectTrigger>
                        <SelectContent>
                          {carMakes.map((make) => (
                            <SelectItem key={make.toLowerCase()} value={make}>{make}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div>
                      <Label htmlFor="model">Model *</Label>
                      <Select
                        value={formData.model}
                        onValueChange={(value) => setFormData(prev => ({ ...prev, model: value }))}
                        disabled={!formData.make}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder={formData.make ? "Select model" : "Select make first"} />
                        </SelectTrigger>
                        <SelectContent>
                          {formData.make && carModels[formData.make] ?
                            carModels[formData.make].map((model) => (
                              <SelectItem key={model.toLowerCase()} value={model}>{model}</SelectItem>
                            )) :
                            <SelectItem value="other">Other</SelectItem>
                          }
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <Label htmlFor="year">Year *</Label>
                      <Select value={formData.year} onValueChange={(value) => setFormData(prev => ({ ...prev, year: value }))}>
                        <SelectTrigger>
                          <SelectValue placeholder="Select year" />
                        </SelectTrigger>
                        <SelectContent>
                          {Array.from({ length: 25 }, (_, i) => 2024 - i).map(year => (
                            <SelectItem key={year} value={year.toString()}>{year}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    {oioLive && (
                      <div className="md:col-span-2">
                        <Label htmlFor="vin">VIN (optional)</Label>
                        <Input id="vin" value={vin} onChange={(e) => setVin(e.target.value)} placeholder="17 characters, on the dashboard or door frame" className="font-mono uppercase" />
                        <p className="mt-1 text-xs text-muted-foreground">Ties the listing to one car so it can't be listed twice. It can't be changed later.</p>
                      </div>
                    )}

                    <div>
                      <Label htmlFor="mileage">Mileage (km)</Label>
                      <Input id="mileage" type="number" value={formData.mileage} onChange={(e) => setFormData(prev => ({ ...prev, mileage: e.target.value }))} placeholder="Enter mileage" />
                    </div>

                    <div>
                      <Label htmlFor="price">Price (₦) *</Label>
                      <Input id="price" type="number" value={formData.price} onChange={(e) => setFormData(prev => ({ ...prev, price: e.target.value }))} placeholder="Enter price" required />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <Label htmlFor="condition">Condition *</Label>
                      <Select value={formData.condition} onValueChange={(value) => setFormData(prev => ({ ...prev, condition: value }))}>
                        <SelectTrigger>
                          <SelectValue placeholder="Select condition" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="brand-new">Brand New</SelectItem>
                          <SelectItem value="foreign-used">Foreign Used</SelectItem>
                          <SelectItem value="nigerian-used">Nigerian Used</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div>
                      <Label htmlFor="fuel-type">Fuel Type</Label>
                      <Select value={formData.fuelType} onValueChange={(value) => setFormData(prev => ({ ...prev, fuelType: value }))}>
                        <SelectTrigger>
                          <SelectValue placeholder="Select fuel type" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="petrol">Petrol</SelectItem>
                          <SelectItem value="diesel">Diesel</SelectItem>
                          <SelectItem value="hybrid">Hybrid</SelectItem>
                          <SelectItem value="electric">Electric</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div>
                      <Label htmlFor="transmission">Transmission</Label>
                      <Select value={formData.transmission} onValueChange={(value) => setFormData(prev => ({ ...prev, transmission: value }))}>
                        <SelectTrigger>
                          <SelectValue placeholder="Select transmission" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="automatic">Automatic</SelectItem>
                          <SelectItem value="manual">Manual</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <Label htmlFor="color">Color</Label>
                      <Input id="color" value={formData.color} onChange={(e) => setFormData(prev => ({ ...prev, color: e.target.value }))} placeholder="Enter color" />
                    </div>

                    <div>
                      <Label htmlFor="state">State *</Label>
                      <Select value={formData.state} onValueChange={(value) => setFormData(prev => ({ ...prev, state: value, area: '' }))}>
                        <SelectTrigger>
                          <SelectValue placeholder="Select state" />
                        </SelectTrigger>
                        <SelectContent>
                          {Object.keys(stateAreas).map((state) => (
                            <SelectItem key={state} value={state}>{state}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <Label htmlFor="area">Area *</Label>
                      <Select value={formData.area} onValueChange={(value) => setFormData(prev => ({ ...prev, area: value }))} disabled={!formData.state}>
                        <SelectTrigger>
                          <SelectValue placeholder={formData.state ? "Select area" : "Select state first"} />
                        </SelectTrigger>
                        <SelectContent>
                          {formData.state && stateAreas[formData.state]?.map((area) => (
                            <SelectItem key={area} value={area}>{area}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="flex items-end">
                      {/* spacer */}
                    </div>
                  </div>

                  <div>
                    <Label htmlFor="description">Description</Label>
                    <Textarea id="description" value={formData.description} onChange={(e) => setFormData(prev => ({ ...prev, description: e.target.value }))} placeholder="Describe your car's condition, history, and any additional details..." rows={4} />
                  </div>

                  <div>
                    <Label>Features & Accessories</Label>
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mt-2">
                      {carFeatures.map((feature) => (
                        <div key={feature} className="flex items-center space-x-2">
                          <Checkbox id={feature} checked={formData.features.includes(feature)} onCheckedChange={(checked) => handleFeatureChange(feature, checked as boolean)} />
                          <Label htmlFor={feature} className="text-sm">{feature}</Label>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <Label className="mb-2 block text-base">Photos or video *</Label>
                    <MediaPicker
                      kind={mediaKind}
                      onKindChange={setMediaKind}
                      photos={photos}
                      onPhotosChange={setPhotos}
                      video={video}
                      onVideoChange={setVideo}
                      onBusyChange={setMediaBusy}
                      maxPhotos={MAX_LISTING_PHOTOS}
                    />
                  </div>

                  {listingPlansEnabled && (
                    <div className="mt-8 p-4 bg-background rounded-lg">
                      <h3 className="font-semibold mb-2">Listing Summary</h3>
                      <div className="space-y-1 text-sm">
                        <div>Plan: <span className="font-medium">{pricingPlans.find(p => p.id === selectedPlan)?.name}</span></div>
                        <div>Price: <span className="font-medium">{pricingPlans.find(p => p.id === selectedPlan)?.price}</span></div>
                        <div>Duration: <span className="font-medium">{pricingPlans.find(p => p.id === selectedPlan)?.duration}</span></div>
                      </div>
                    </div>
                  )}

                  <Button type="submit" className="w-full mt-6 bg-primary hover:bg-primary/90" disabled={loading || mediaBusy}>
                    {mediaBusy ? "Preparing photos and video..." : loading ? "Uploading and creating listing..." :
                      (!listingPlansEnabled || selectedPlan === "free") ? "Submit Free Listing" :
                      `Proceed to Payment (${pricingPlans.find(p => p.id === selectedPlan)?.price})`}
                  </Button>
                </form>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SellYourCar;
