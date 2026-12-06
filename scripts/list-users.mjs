const CLERK_SECRET_KEY = process.env.CLERK_SECRET_KEY;
if (!CLERK_SECRET_KEY) {
  console.error("CLERK_SECRET_KEY is required.");
  process.exit(1);
}
const res = await fetch("https://api.clerk.com/v1/users?limit=10", {
  headers: {
    Authorization: `Bearer ${CLERK_SECRET_KEY}`
  }
});
const users = await res.json();
users.forEach(u => {
  console.log(`ID: ${u.id} | Email: ${u.email_addresses?.[0]?.email_address} | Role: ${u.public_metadata?.role}`);
});
