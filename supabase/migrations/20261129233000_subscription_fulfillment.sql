-- Privacy Ducks monthly subscription fulfillment foundation
-- Additive only. Does not update or backfill any existing customer records.
CREATE UNIQUE INDEX IF NOT EXISTS subscription_cases_id_owner_uniq
 ON public.subscription_cases(id,user_id);

CREATE TABLE IF NOT EXISTS public.subscription_site_tasks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 case_id uuid NOT NULL,
 user_id uuid NOT NULL,
 site_slug text NOT NULL REFERENCES public.supported_sites(slug),
 status text NOT NULL DEFAULT 'research_needed'
   CHECK (status IN ('research_needed','manual_action','ready_to_send','submitted','awaiting_reply','customer_action','verified_removed','unable_to_verify','not_found','closed')),
 channel text NOT NULL DEFAULT 'unverified'
   CHECK (channel IN ('unverified','email','manual_form','official_portal','api')),
 provider_reference text CHECK (provider_reference IS NULL OR char_length(provider_reference)<=1500),
 verification_reference text CHECK (verification_reference IS NULL OR char_length(verification_reference)<=1500),
 internal_note text CHECK (internal_note IS NULL OR char_length(internal_note)<=1500),
 reviewed_by uuid REFERENCES public.case_administrators(user_id),
 last_action_at timestamptz,
 verified_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT subscription_site_tasks_case_owner_fkey FOREIGN KEY (case_id,user_id)
   REFERENCES public.subscription_cases(id,user_id) ON DELETE CASCADE,
 CONSTRAINT subscription_site_tasks_case_site_key UNIQUE (case_id,site_slug),
 CONSTRAINT subscription_site_tasks_proven_submission CHECK
  (status NOT IN ('submitted','awaiting_reply','verified_removed') OR provider_reference IS NOT NULL),
 CONSTRAINT subscription_site_tasks_proven_removal CHECK
  (status<>'verified_removed' OR (verification_reference IS NOT NULL AND verified_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS subscription_site_tasks_owner_idx ON public.subscription_site_tasks(user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS subscription_site_tasks_site_idx ON public.subscription_site_tasks(site_slug);

CREATE TABLE IF NOT EXISTS public.subscription_custom_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 case_id uuid NOT NULL,
 user_id uuid NOT NULL,
 listing_url text NOT NULL CHECK (char_length(listing_url) BETWEEN 12 AND 1500 AND listing_url ~ '^https://'),
 site_name text NOT NULL CHECK (char_length(btrim(site_name)) BETWEEN 2 AND 120),
 customer_note text CHECK (customer_note IS NULL OR char_length(customer_note)<=500),
 billing_period_start timestamptz NOT NULL,
 slot smallint NOT NULL CHECK (slot BETWEEN 1 AND 5),
 status text NOT NULL DEFAULT 'review_needed'
  CHECK (status IN ('review_needed','research_needed','manual_action','submitted','awaiting_reply','needs_customer','verified_removed','unable_to_verify','rejected')),
 internal_note text CHECK (internal_note IS NULL OR char_length(internal_note)<=1500),
 provider_reference text CHECK (provider_reference IS NULL OR char_length(provider_reference)<=1500),
 verification_reference text CHECK (verification_reference IS NULL OR char_length(verification_reference)<=1500),
 reviewed_by uuid REFERENCES public.case_administrators(user_id),
 submitted_at timestamptz,
 verified_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT subscription_custom_requests_case_owner_fkey FOREIGN KEY (case_id,user_id)
   REFERENCES public.subscription_cases(id,user_id) ON DELETE CASCADE,
 CONSTRAINT subscription_custom_requests_case_link_key UNIQUE (case_id,listing_url),
 CONSTRAINT subscription_custom_requests_period_slot_key UNIQUE (case_id,billing_period_start,slot),
 CONSTRAINT subscription_custom_requests_proven_submission CHECK
  (status NOT IN ('submitted','awaiting_reply','verified_removed') OR provider_reference IS NOT NULL),
 CONSTRAINT subscription_custom_requests_proven_removal CHECK
  (status<>'verified_removed' OR (verification_reference IS NOT NULL AND verified_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS subscription_custom_requests_owner_idx
 ON public.subscription_custom_requests(user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS subscription_custom_requests_queue_idx
 ON public.subscription_custom_requests(status,created_at);

-- Both tables are service-managed. The browser can only receive sanitized results
-- from an authenticated Edge Function that validates membership and role.
ALTER TABLE public.subscription_site_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_custom_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON public.subscription_site_tasks FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON public.subscription_custom_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.subscription_site_tasks TO service_role;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.subscription_custom_requests TO service_role;
