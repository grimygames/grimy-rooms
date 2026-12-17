import Stripe from 'npm:stripe@^22';
import { createClient } from 'npm:@supabase/supabase-js@^2';

const stripe = new Stripe(Deno.env.get('STRIPE_API_KEY') ?? '');
const webhookSecret = Deno.env.get('STRIPE_WEBHOOK_SIGNING_SECRET') ?? '';
const cryptoProvider = Stripe.createSubtleCryptoProvider();

const supabaseAdmin = createClient(
  Deno.env.get('SUPABASE_URL') ?? '',
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
);

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return new Response('Method Not Allowed', { status: 405 });
  }

  const signature = req.headers.get('Stripe-Signature');
  if (!signature || !webhookSecret) {
    return new Response('Missing Stripe signature or signing secret', { status: 400 });
  }

  // Raw text is required for Stripe webhook signature verification
  const rawBody = await req.text();

  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(
      rawBody,
      signature,
      webhookSecret,
      undefined,
      cryptoProvider
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid signature';
    return new Response(`Webhook signature error: ${msg}`, { status: 400 });
  }

  if (
    event.type !== 'checkout.session.completed' &&
    event.type !== 'checkout.session.async_payment_succeeded'
  ) {
    return Response.json({ received: true, ignored: event.type });
  }

  const session = event.data.object as Stripe.Checkout.Session;

  if (session.payment_status !== 'paid') {
    return Response.json({ received: true, waiting_for_payment: true });
  }

  const userId = session.client_reference_id;
  if (!userId || !UUID_REGEX.test(userId)) {
    console.error('Invalid or missing client_reference_id on session:', session.id);
    // Return 200 so Stripe does not retry a permanently unlinked checkout session
    return Response.json({ received: true, skipped: 'invalid_user_id' });
  }

  // Retrieve line items with Product metadata expanded
  let totalBucks = 0;
  try {
    const lineItems = await stripe.checkout.sessions.listLineItems(session.id, {
      expand: ['data.price.product']
    });

    for (const item of lineItems.data) {
      const price = item.price;
      const product =
        price?.product && typeof price.product === 'object' && !('deleted' in price.product)
          ? (price.product as Stripe.Product)
          : null;

      const metaVal = product?.metadata?.grime_bucks ?? price?.metadata?.grime_bucks;
      const perUnit = Number(metaVal);
      if (Number.isInteger(perUnit) && perUnit > 0) {
        totalBucks += perUnit * (item.quantity ?? 1);
      }
    }
  } catch (err) {
    console.error('Failed to retrieve Stripe line items:', err);
    return new Response('Failed to load line items', { status: 500 });
  }

  if (totalBucks <= 0) {
    console.error('No grime_bucks metadata found for session:', session.id);
    return Response.json({ received: true, skipped: 'missing_grime_bucks_metadata' });
  }

  const { data, error } = await supabaseAdmin.rpc('fulfill_stripe_bucks', {
    p_session_id: session.id,
    p_event_id: event.id,
    p_user_id: userId,
    p_bucks: totalBucks,
    p_amount_total: session.amount_total ?? null
  });

  if (error || !data?.ok) {
    console.error('fulfill_stripe_bucks failed:', error || data);
    return new Response('Database fulfillment error', { status: 500 });
  }

  return Response.json({ received: true, fulfilled: data });
});