import { useEffect, useMemo, useState } from "react";
import { Plus, Trash2 } from "@/components/ui/phosphor-icons";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState, LoadingState } from "@/components/ui/state";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SearchField } from "@/components/ui/search-field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import {
  getBundleComponents,
  getCatalogItems,
  removeBundleComponent,
  saveBundleComponent,
  type ProductBundleComponent,
  type StoreCatalogItem,
} from "@/lib/storage";

interface ProductBundleManagerProps {
  product: StoreCatalogItem;
}

export default function ProductBundleManager({
  product,
}: ProductBundleManagerProps) {
  const { toast } = useToast();
  const [isLoading, setIsLoading] = useState(true);
  const [components, setComponents] = useState<ProductBundleComponent[]>([]);
  const [catalogItems, setCatalogItems] = useState<StoreCatalogItem[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [childProductId, setChildProductId] = useState("");
  const [quantityRequired, setQuantityRequired] = useState("1");
  const [notes, setNotes] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const loadData = async () => {
      setIsLoading(true);
      try {
        const [bundleRows, catalogRows] = await Promise.all([
          getBundleComponents(product.id),
          getCatalogItems(),
        ]);
        if (!cancelled) {
          setComponents(bundleRows);
          setCatalogItems(catalogRows);
        }
      } catch (error) {
        if (!cancelled) {
          toast({
            title: t("Couldn't load data"),
            description: t("Failed to load bundle items."),
            variant: "destructive",
          });
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };
    void loadData();
    return () => {
      cancelled = true;
    };
  }, [product.id, toast]);

  const availableChildren = useMemo(() => {
    const existingIds = new Set(components.map((component) => component.childProductId));
    return catalogItems.filter((item) => {
      if (item.id === product.id || item.itemType === "bundle" || existingIds.has(item.id)) {
        return false;
      }
      if (!searchQuery) {
        return true;
      }
      const haystack = `${item.customName} ${item.categoryLabel}`.toLowerCase();
      return haystack.includes(searchQuery.toLowerCase());
    });
  }, [catalogItems, components, product.id, searchQuery]);

  const handleAdd = async () => {
    if (!childProductId) {
      return;
    }
    setIsSaving(true);
    try {
      const saved = await saveBundleComponent(product.id, {
        childProductId,
        quantityRequired: Number(quantityRequired || 1),
        notes: notes || undefined,
      });
      setComponents((current) =>
        current.some((component) => component.id === saved.id)
          ? current.map((component) => (component.id === saved.id ? saved : component))
          : [...current, saved],
      );
      setChildProductId("");
      setQuantityRequired("1");
      setNotes("");
      setSearchQuery("");
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        description:
          (error instanceof Error && error.message) ||
          t("Failed to add bundle item."),
        variant: "destructive",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleRemove = async (component: ProductBundleComponent) => {
    setIsSaving(true);
    try {
      await removeBundleComponent(product.id, component.id);
      setComponents((current) =>
        current.filter((currentComponent) => currentComponent.id !== component.id),
      );
    } catch (error) {
      toast({
        title: t("Couldn't delete"),
        description:
          (error instanceof Error && error.message) ||
          t("Failed to remove bundle item."),
        variant: "destructive",
      });
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return <LoadingState density="compact" className="py-8" label={t("Loading...")} />;
  }

  return (
    <div className="space-y-4">
      <Card className="korvin-dialog-surface">
        <CardContent className="pt-4 space-y-4">
          <SearchField
            placeholder={t("Search catalog items...")}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onClear={() => setSearchQuery("")}
            clearLabel={t("Clear search")}
          />
          <div className="grid gap-4 md:grid-cols-2">
            <Field>
              <FieldLabel>{t("Child catalog item")}</FieldLabel>
              <Select value={childProductId} onValueChange={setChildProductId}>
                <SelectTrigger>
                  <SelectValue placeholder={t("Select catalog item")} />
                </SelectTrigger>
                <SelectContent>
                  {availableChildren.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.customName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel>{t("Quantity required")}</FieldLabel>
              <Input value={quantityRequired} onChange={(e) => setQuantityRequired(e.target.value)} />
            </Field>
          </div>
          <Field>
            <FieldLabel>{t("Notes")}</FieldLabel>
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          <div className="flex justify-end">
            <Button type="button" onClick={handleAdd} disabled={isSaving || !childProductId}>
              <Plus className="mr-2 h-4 w-4" />
              {t("Add bundle item")}
            </Button>
          </div>
        </CardContent>
      </Card>

      {components.length === 0 ? (
        <EmptyState
          density="compact"
          icon={<StaticModuleIcon module="products-services" className="h-10 w-10" />}
          title={t("No bundle items yet")}
          description={t("Add direct child catalog items to this bundle.")}
          className="border-0 bg-transparent py-8"
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("Item")}</TableHead>
              <TableHead>{t("Type")}</TableHead>
              <TableHead>{t("Quantity")}</TableHead>
              <TableHead>{t("Actions")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {components.map((component) => (
              <TableRow key={component.id}>
                <TableCell>{component.childProductName}</TableCell>
                <TableCell>{t(component.childProductType)}</TableCell>
                <TableCell>{component.quantityRequired}</TableCell>
                <TableCell>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => handleRemove(component)}
                    disabled={isSaving}
                    aria-label={t("Remove bundle item")}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
