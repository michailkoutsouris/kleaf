import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Building2 } from "@/components/ui/phosphor-icons";

import OrganizationCreateForm from "@/components/OrganizationCreateForm";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { t, getLanguage, setLanguage, type Language } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const OrganizationSetup = () => {
  const navigate = useNavigate();
  const [activeLanguage, setActiveLanguage] = useState<Language>(() =>
    getLanguage(),
  );

  const handleLanguageChange = (lang: Language) => {
    setActiveLanguage(lang);
    setLanguage(lang);
  };

  return (
    <div className="korvin-login-bg flex min-h-screen flex-col">
      <header className="relative z-10 mx-auto flex w-full max-w-[1280px] flex-wrap items-start justify-between gap-3 px-5 py-4 lg:flex-nowrap lg:items-center lg:px-8">
        <Link to="/" className="transition-opacity hover:opacity-80">
          <img
            src="/logo-dark.svg"
            alt="LM Korvin"
            className="h-8 object-contain"
          />
        </Link>

        <div className="flex w-full flex-wrap items-center justify-end gap-2.5 sm:w-auto">
          <span className="hidden items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[0.72rem] font-medium text-white/45 backdrop-blur sm:inline-flex">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            {t("Beta")}
          </span>

          <div className="flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-white/[0.03] p-0.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className={cn(
                "h-10 px-3 text-xs font-medium lg:h-7 lg:px-2.5",
                activeLanguage === "el"
                  ? "bg-white/10 text-white/80"
                  : "text-white/35 hover:text-white/60",
              )}
              onClick={() => handleLanguageChange("el")}
              aria-pressed={activeLanguage === "el"}
            >
              EL
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className={cn(
                "h-10 px-3 text-xs font-medium lg:h-7 lg:px-2.5",
                activeLanguage === "en"
                  ? "bg-white/10 text-white/80"
                  : "text-white/35 hover:text-white/60",
              )}
              onClick={() => handleLanguageChange("en")}
              aria-pressed={activeLanguage === "en"}
            >
              EN
            </Button>
          </div>
        </div>
      </header>

      <main className="relative z-10 flex flex-1 items-center justify-center px-5 py-8">
        <div className="w-full max-w-[560px]">
          <Card className="border-white/[0.08] bg-white/[0.03] shadow-2xl shadow-black/40 backdrop-blur-xl">
            <CardHeader className="space-y-1.5 pb-4">
              <div className="flex items-center gap-2">
                <Building2 className="h-5 w-5 text-primary" />
                <CardTitle className="text-xl font-semibold text-white">
                  {t("Organization Setup")}
                </CardTitle>
              </div>
              <CardDescription className="text-white/40">
                {t("Set up your business to start using LM Korvin")}
              </CardDescription>
            </CardHeader>

            <CardContent>
              <OrganizationCreateForm
                tone="page"
                showSkipButton
                onSkip={() => navigate("/dashboard", { replace: true })}
                onCreated={() => navigate("/dashboard", { replace: true })}
              />
            </CardContent>
          </Card>
        </div>
      </main>

      <footer className="relative z-10 py-4 text-center">
        <p className="text-[0.7rem] text-white/20">
          &copy; {new Date().getFullYear()} LM Korvin &mdash;{" "}
          <Link
            to="/"
            className="inline-flex min-h-10 items-center underline decoration-white/10 underline-offset-2 transition-colors hover:text-white/40 lg:min-h-0"
          >
            lmcorvin.com
          </Link>
        </p>
      </footer>
    </div>
  );
};

export default OrganizationSetup;
