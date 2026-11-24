import { useEffect, type ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { t } from "@/lib/i18n";
import { PageHeader } from "@/components/ui/glass";

type Section = {
  id: string;
  title: string;
  body: ReactNode;
};

const SectionCard = ({ section }: { section: Section }) => (
  <Card id={section.id} className="border-border/90">
    <CardHeader className="pb-3">
      <CardTitle className="text-lg font-heading">{section.title}</CardTitle>
    </CardHeader>
    <CardContent className="space-y-3 text-sm leading-6 text-foreground/95">{section.body}</CardContent>
  </Card>
);

export default function PrivacyPolicy() {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const websiteUrl = new URL(
    import.meta.env.VITE_API_URL || "/api",
    window.location.origin
  ).origin;

  const sections: Section[] = [
    {
      id: "introduction",
      title: t("Introduction"),
      body: <p>{t("privacy_intro")}</p>,
    },
    {
      id: "collection",
      title: t("Information We Collect"),
      body: (
        <>
          <div>
            <h3 className="mb-1 text-sm font-semibold">{t("Account Information")}</h3>
            <p>{t("privacy_account_info")}</p>
          </div>
          <div>
            <h3 className="mb-1 text-sm font-semibold">{t("Business Data")}</h3>
            <p>{t("privacy_business_data")}</p>
          </div>
          <div>
            <h3 className="mb-1 text-sm font-semibold">{t("Gmail API Data")}</h3>
            <p>{t("privacy_gmail_data")}</p>
            <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
              <li>{t("privacy_gmail_point_1")}</li>
              <li>{t("privacy_gmail_point_2")}</li>
              <li>{t("privacy_gmail_point_3")}</li>
            </ul>
          </div>
        </>
      ),
    },
    {
      id: "usage",
      title: t("How We Use Your Information"),
      body: (
        <>
          <p>{t("privacy_usage_intro")}</p>
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
            <li>{t("privacy_usage_1")}</li>
            <li>{t("privacy_usage_2")}</li>
            <li>{t("privacy_usage_3")}</li>
            <li>{t("privacy_usage_4")}</li>
            <li>{t("privacy_usage_5")}</li>
          </ul>
        </>
      ),
    },
    {
      id: "gmail-use",
      title: t("Gmail API Specific Use"),
      body: (
        <>
          <p>{t("privacy_gmail_specific")}</p>
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
            <li>{t("privacy_gmail_use_1")}</li>
            <li>{t("privacy_gmail_use_2")}</li>
            <li>{t("privacy_gmail_use_3")}</li>
            <li>{t("privacy_gmail_use_4")}</li>
          </ul>
          <p className="font-semibold">{t("privacy_gmail_no_share")}</p>
        </>
      ),
    },
    {
      id: "security",
      title: t("Data Storage and Security"),
      body: (
        <>
          <p>{t("privacy_security_intro")}</p>
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
            <li>{t("privacy_security_1")}</li>
            <li>{t("privacy_security_2")}</li>
            <li>{t("privacy_security_3")}</li>
            <li>{t("privacy_security_4")}</li>
          </ul>
        </>
      ),
    },
    {
      id: "retention",
      title: t("Data Retention"),
      body: (
        <>
          <p>{t("privacy_retention_intro")}</p>
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
            <li>{t("privacy_retention_1")}</li>
            <li>{t("privacy_retention_2")}</li>
            <li>{t("privacy_retention_3")}</li>
          </ul>
        </>
      ),
    },
    {
      id: "rights",
      title: t("Your Rights (GDPR)"),
      body: (
        <>
          <p>{t("privacy_rights_intro")}</p>
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
            <li>
              <strong>{t("Right to Access")}:</strong> {t("privacy_right_access")}
            </li>
            <li>
              <strong>{t("Right to Rectification")}:</strong> {t("privacy_right_rectification")}
            </li>
            <li>
              <strong>{t("Right to Erasure")}:</strong> {t("privacy_right_erasure")}
            </li>
            <li>
              <strong>{t("Right to Data Portability")}:</strong> {t("privacy_right_portability")}
            </li>
            <li>
              <strong>{t("Right to Withdraw Consent")}:</strong> {t("privacy_right_withdraw")}
            </li>
          </ul>
        </>
      ),
    },
    {
      id: "third-party",
      title: t("Third-Party Services"),
      body: (
        <>
          <p>{t("privacy_third_party_intro")}</p>
            <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
              <li>
                <strong>{t("Google Gmail API")}:</strong> {t("privacy_third_party_gmail")}
              </li>
              <li>
                <strong>{t("Airbnb & Booking.com")}:</strong> {t("privacy_third_party_platforms")}
              </li>
            </ul>
        </>
      ),
    },
    {
      id: "children",
      title: t("Children's Privacy"),
      body: <p>{t("privacy_children")}</p>,
    },
    {
      id: "changes",
      title: t("Changes to This Privacy Policy"),
      body: <p>{t("privacy_changes")}</p>,
    },
    {
      id: "contact",
      title: t("Contact Us"),
      body: (
        <>
          <p>{t("privacy_contact_intro")}</p>
          <div className="space-y-1 rounded-md border border-border bg-secondary/30 p-3">
            <p>
              <strong>{t("Email")}:</strong> support@lmcorvin.com
            </p>
            <p>
              <strong>{t("Website")}:</strong> {websiteUrl}
            </p>
          </div>
        </>
      ),
    },
    {
      id: "google-policy",
      title: t("Google API Services User Data Policy"),
      body: (
        <>
          <p>{t("privacy_google_api_policy")}</p>
          <a
            href="https://developers.google.com/terms/api-services-user-data-policy"
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary underline-offset-4 hover:underline"
          >
            {t("View Google API Services User Data Policy")}
          </a>
        </>
      ),
    },
  ];

  return (
    <div className="min-h-screen bg-background">
      <div className="container mx-auto max-w-5xl px-4 py-12">
        <PageHeader
          kicker={`${t("Last updated")}: ${t("November 7, 2025")}`}
          title={t("Privacy Policy")}
          description={t("How LM Korvin stores, processes and protects account and transaction data.")}
        />

        <Card className="mt-6 border-border/90 bg-secondary/25">
          <CardContent className="flex flex-wrap items-center gap-2 py-4">
            {sections.map((section) => (
              <a key={section.id} href={`#${section.id}`}>
                <Badge icon={null} variant="outline" className="hover:bg-secondary">
                  {section.title}
                </Badge>
              </a>
            ))}
          </CardContent>
        </Card>

        <div className="mt-6 space-y-4">
          {sections.map((section) => (
            <SectionCard key={section.id} section={section} />
          ))}
        </div>

        <p className="mt-10 text-center text-sm text-muted-foreground">
          © 2025 LM Korvin. {t("All rights reserved")}.
        </p>
      </div>
    </div>
  );
}
