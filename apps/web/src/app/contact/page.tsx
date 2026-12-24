import { PublicPage } from "@/components/public-page";

export default function ContactPage() {
  const email = process.env.NEXT_PUBLIC_SUPPORT_EMAIL;
  const phone = process.env.NEXT_PUBLIC_SUPPORT_PHONE;
  return <PublicPage title="Contact us" intro="For product enquiries, onboarding assistance, billing questions or support, use the verified contact channels published below." sections={[
    { heading: "Customer support", paragraphs: [email ? "Email our support team at " + email + "." : "The support email address has not yet been configured. It must be published before the service is opened to paying customers.", phone ? "You can also call " + phone + "." : "A support phone number will be shown only after it has been verified and approved for publication."] },
    { heading: "Business and legal correspondence", paragraphs: ["For formal notices, use the verified legal entity name and business address shown below. Do not send sensitive credentials, payment card details, CVV or UPI PINs through ordinary email."] },
    { heading: "Response expectations", paragraphs: ["Support hours, expected response times and escalation arrangements will be published before commercial launch. No 24/7 or guaranteed response commitment is made unless expressly stated in a signed service agreement."] }
  ]} />;
}
