"use client";

import * as React from "react";
import Image from "next/image";
import { DragDropContext, Draggable, Droppable, type DropResult } from "@hello-pangea/dnd";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Eye,
  GripVertical,
  ImageIcon,
  Info,
  Loader2,
  Package,
  Plus,
  Save,
  Settings,
  Trash2,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { imageUrl } from "@/lib/imageUrl";
import { hasEmptyProductOptionLabels } from "@/lib/product-option-validation";
import { cn } from "@/lib/utils";

import { DashboardStatusPill } from "./dashboard.design";
import type {
  CategoryOption,
  ProductFormState,
  ProductOption,
  ProductOptionGroup,
} from "./dashboard.types";
import { formatCurrency } from "./dashboard.utils";

type ProductEditorDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  formState: ProductFormState;
  setFormState: React.Dispatch<React.SetStateAction<ProductFormState>>;
  availableCategories: CategoryOption[];
  onCreateCategory: (title: string) => Promise<CategoryOption | null>;
  editingProductId: string | null;
  submitting: boolean;
  uploadingImage: boolean;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  onImageUpload: (event: React.ChangeEvent<HTMLInputElement>) => void;
};

const fieldClass =
  "mt-1 h-10 rounded-none border-2 border-gray-200 bg-white px-2.5 text-sm font-medium text-[#09193B] shadow-none placeholder:text-gray-400 focus-visible:border-[#09193B] focus-visible:ring-0";

const compactFieldClass =
  "mt-1 h-9 rounded-none border-2 border-gray-200 bg-white px-2 text-xs font-medium text-[#09193B] shadow-none placeholder:text-gray-400 focus-visible:border-[#09193B] focus-visible:ring-0";

const labelClass = "text-[10px] font-black uppercase tracking-[0.12em] text-gray-500";

const checkboxClass =
  "rounded-none border-2 border-gray-300 data-[state=checked]:border-[#09193B] data-[state=checked]:bg-[#09193B] data-[state=checked]:text-white";

function EditorPanel({
  step,
  title,
  headerExtra,
  className,
  bodyClassName,
  children,
}: {
  step?: number;
  title: string;
  headerExtra?: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={cn("flex min-h-0 flex-col overflow-hidden bg-white", className)}>
      <header className="flex shrink-0 items-center gap-2 border-b-2 border-gray-200 px-4 py-2.5">
        {step ? (
          <span className="flex h-6 w-6 shrink-0 items-center justify-center bg-[#09193B] text-xs font-black text-white">
            {step}
          </span>
        ) : null}
        <h3 className="truncate text-sm font-black tracking-tight text-[#09193B]">{title}</h3>
        {headerExtra ? <div className="ml-auto shrink-0">{headerExtra}</div> : null}
      </header>
      <div className={cn("min-h-0 flex-1 overflow-hidden p-4", bodyClassName)}>{children}</div>
    </section>
  );
}

export function ProductEditorDialog({
  open,
  onOpenChange,
  formState,
  setFormState,
  availableCategories,
  onCreateCategory,
  editingProductId,
  submitting,
  uploadingImage,
  onSubmit,
  onImageUpload,
}: ProductEditorDialogProps) {
  const [newCategory, setNewCategory] = React.useState("");
  const [creatingCategory, setCreatingCategory] = React.useState(false);
  const [activeGroupKey, setActiveGroupKey] = React.useState<string | null>(null);
  const [mobileStep, setMobileStep] = React.useState(0);

  React.useEffect(() => {
    if (!open) return;
    setFormState((current) => {
      let anyChanged = false;
      const optionGroups = current.optionGroups.map((group) => {
        if (group.selectionType !== "single") return group;
        let keptDefault = false;
        let groupChanged = false;
        const options = group.options.map((option) => {
          if (!option.isDefault) return option;
          if (keptDefault) {
            groupChanged = true;
            anyChanged = true;
            return { ...option, isDefault: false };
          }
          keptDefault = true;
          return option;
        });
        return groupChanged ? { ...group, options } : group;
      });
      return anyChanged ? { ...current, optionGroups } : current;
    });
  }, [open, setFormState]);

  const numericPrice = Number(formState.price);
  const hasValidPrice =
    formState.price.trim() !== "" && Number.isFinite(numericPrice) && numericPrice > 0;
  const hasName = formState.name.trim().length > 0;
  const hasCategories = formState.categories.length > 0;
  const imagePreviewUrl = formState.image
    ? imageUrl(formState.image).width(800).height(600).url()
    : null;
  const selectedCategories = availableCategories.filter((category) =>
    formState.categories.includes(category._id)
  );
  const availableToAdd = availableCategories.filter(
    (category) => !formState.categories.includes(category._id)
  );

  const optionGroups = formState.optionGroups;
  const activeGroup =
    optionGroups.find((group) => group._key === activeGroupKey) ?? optionGroups[0];
  const activeGroupIndex = activeGroup
    ? optionGroups.findIndex((group) => group._key === activeGroup._key)
    : -1;
  const totalOptions = optionGroups.reduce((total, group) => total + group.options.length, 0);
  const hasIncompleteOptions = hasEmptyProductOptionLabels(optionGroups);
  const previewSelectedOptionKeys = activeGroup
    ? (activeGroup.selectionType === "single"
        ? activeGroup.options.filter((option) => option.isDefault).slice(0, 1)
        : activeGroup.options.filter((option) => option.isDefault)
      ).map((option) => option._key)
    : [];

  const handleCreateCategory = async () => {
    if (!newCategory.trim()) return;
    setCreatingCategory(true);
    const category = await onCreateCategory(newCategory);
    setCreatingCategory(false);
    if (!category) return;
    setFormState((current) => ({
      ...current,
      categories: current.categories.includes(category._id)
        ? current.categories
        : [...current.categories, category._id],
    }));
    setNewCategory("");
  };

  const addCategory = (categoryId: string) => {
    if (!categoryId) return;
    setFormState((current) => ({
      ...current,
      categories: current.categories.includes(categoryId)
        ? current.categories
        : [...current.categories, categoryId],
    }));
  };

  const removeCategory = (categoryId: string) => {
    setFormState((current) => ({
      ...current,
      categories: current.categories.filter((value) => value !== categoryId),
    }));
  };

  const updateGroup = (
    groupIndex: number,
    updater: (group: ProductOptionGroup) => ProductOptionGroup
  ) => {
    setFormState((current) => ({
      ...current,
      optionGroups: current.optionGroups.map((group, index) =>
        index === groupIndex ? updater(group) : group
      ),
    }));
  };

  const addOptionGroup = () => {
    const key = `group-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setFormState((current) => ({
      ...current,
      optionGroups: [
        ...current.optionGroups,
        {
          _key: key,
          title: "",
          description: "",
          required: false,
          selectionType: "single",
          options: [],
        },
      ],
    }));
    setActiveGroupKey(key);
  };

  const removeOptionGroup = (groupIndex: number) => {
    setFormState((current) => ({
      ...current,
      optionGroups: current.optionGroups.filter((_, index) => index !== groupIndex),
    }));
  };

  const addOption = (groupIndex: number) => {
    updateGroup(groupIndex, (group) => ({
      ...group,
      options: [
        ...group.options,
        {
          _key: `option-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          label: "",
          description: "",
          priceDelta: 0,
          isDefault: false,
        },
      ],
    }));
  };

  const updateOption = (
    groupIndex: number,
    optionIndex: number,
    patch: Partial<ProductOption>
  ) => {
    updateGroup(groupIndex, (group) => {
      const updated = group.options.map((option, index) =>
        index === optionIndex ? { ...option, ...patch } : option
      );
      const options =
        patch.isDefault === true && group.selectionType === "single"
          ? updated.map((option, index) =>
              index === optionIndex ? option : { ...option, isDefault: false }
            )
          : updated;
      return { ...group, options };
    });
  };

  const removeOption = (groupIndex: number, optionIndex: number) => {
    updateGroup(groupIndex, (group) => ({
      ...group,
      options: group.options.filter((_, index) => index !== optionIndex),
    }));
  };

  const handleOptionDragEnd = (result: DropResult) => {
    const { source, destination } = result;
    if (!destination || source.index === destination.index) return;
    updateGroup(activeGroupIndex, (group) => {
      const nextOptions = [...group.options];
      const [moved] = nextOptions.splice(source.index, 1);
      if (!moved) return group;
      nextOptions.splice(destination.index, 0, moved);
      return { ...group, options: nextOptions };
    });
  };

  const changeSelectionType = (value: "single" | "multiple") => {
    updateGroup(activeGroupIndex, (group) => {
      if (value !== "single") return { ...group, selectionType: value };
      let keptDefault = false;
      return {
        ...group,
        selectionType: value,
        options: group.options.map((option) => {
          if (!option.isDefault) return option;
          if (keptDefault) return { ...option, isDefault: false };
          keptDefault = true;
          return option;
        }),
      };
    });
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    onImageUpload(event);
    event.target.value = "";
  };

  const dialogTitle =
    formState.name.trim() || (editingProductId ? "Editar producto" : "Agregar producto");

  const visibilityClass = (stepIndex: number) =>
    mobileStep === stepIndex ? "flex" : "hidden xl:flex";

  const mobileSteps = ["Info", "Foto y categorías", "Opciones", "Vista previa"];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="inset-0 top-0 left-0 grid h-[100dvh] max-h-[100dvh] w-screen max-w-none translate-x-0 translate-y-0 grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden rounded-none border-0 bg-[#f7f8fb] p-0 shadow-none sm:max-w-none"
      >
        <DialogHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b-2 border-gray-200 bg-white px-4 py-2.5 text-left">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-9 w-9 shrink-0 rounded-none border-2 border-gray-200 bg-white text-[#09193B] shadow-none hover:border-[#09193B]"
              onClick={() => onOpenChange(false)}
              aria-label="Volver a productos"
            >
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div className="min-w-0">
              <p className="text-[9px] font-black uppercase tracking-[0.16em] text-[#EB1902]">
                Productos / {editingProductId ? "Editar" : "Nuevo"}
              </p>
              <DialogTitle className="truncate text-base font-black tracking-tight text-[#09193B]">
                {dialogTitle}
              </DialogTitle>
              <DialogDescription className="sr-only">
                {editingProductId
                  ? "Edita la información del producto y envía los cambios para aprobación."
                  : "Completa la información para enviar un nuevo producto a revisión."}
              </DialogDescription>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <DashboardStatusPill tone="accent" className="hidden md:inline-flex">
              {editingProductId ? "Edición" : "Nuevo producto"}
            </DashboardStatusPill>
            <Button
              type="button"
              variant="outline"
              className="hidden h-9 rounded-none border-2 border-gray-200 bg-white px-3 text-[11px] font-black uppercase tracking-wide text-gray-600 shadow-none hover:border-[#09193B] hover:text-[#09193B] sm:inline-flex"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              form="product-editor-form"
              className="h-9 rounded-none bg-[#EB1902] px-3.5 text-[11px] font-black uppercase tracking-wide text-white shadow-none hover:bg-[#c11300]"
              disabled={submitting || uploadingImage || hasIncompleteOptions}
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              <span className="hidden sm:inline">
                {editingProductId ? "Guardar cambios" : "Enviar producto"}
              </span>
              <span className="sm:hidden">Guardar</span>
            </Button>
          </div>
        </DialogHeader>

        <div className="flex min-h-0 flex-col overflow-hidden bg-white">
          <div className="grid shrink-0 grid-cols-4 gap-1 border-b-2 border-gray-200 bg-white px-4 py-2 xl:hidden">
            {mobileSteps.map((label, index) => (
              <button
                key={label}
                type="button"
                onClick={() => setMobileStep(index)}
                className={cn(
                  "h-8 truncate border-2 px-1 text-[10px] font-black uppercase tracking-wide transition-colors",
                  mobileStep === index
                    ? "border-[#09193B] bg-[#09193B] text-white"
                    : "border-gray-200 bg-white text-gray-500"
                )}
              >
                {index + 1}. {label}
              </button>
            ))}
          </div>

          <form id="product-editor-form" onSubmit={onSubmit} className="min-h-0 flex-1 overflow-hidden">
            <div className="grid h-full min-h-0 w-full grid-cols-1 xl:grid-cols-4 xl:divide-x-2 xl:divide-gray-200">
              {/* Columna 1: información principal */}
              <div
                className={cn(
                  "min-h-0 min-w-0 flex-col",
                  visibilityClass(0)
                )}
              >
                <EditorPanel
                  step={1}
                  title="Información principal"
                  className="flex-1"
                  bodyClassName="flex flex-col gap-2.5"
                >
                  <div>
                    <Label htmlFor="product-name" className={labelClass}>
                      Nombre del producto *
                    </Label>
                    <Input
                      id="product-name"
                      className={fieldClass}
                      value={formState.name}
                      onChange={(event) =>
                        setFormState((current) => ({ ...current, name: event.target.value }))
                      }
                      placeholder="Ej. Pizza especial"
                      required
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <Label htmlFor="product-price" className={labelClass}>
                        Precio *
                      </Label>
                      <div className="relative">
                        <span className="pointer-events-none absolute left-2.5 top-[calc(50%+2px)] -translate-y-1/2 text-sm font-black text-gray-500">
                          $
                        </span>
                        <Input
                          id="product-price"
                          className={cn(fieldClass, "pl-6")}
                          type="number"
                          min="0"
                          step="0.01"
                          inputMode="decimal"
                          value={formState.price}
                          onChange={(event) =>
                            setFormState((current) => ({ ...current, price: event.target.value }))
                          }
                          placeholder="0.00"
                          required
                        />
                      </div>
                    </div>
                    <div>
                      <Label htmlFor="product-stock" className={labelClass}>
                        Inventario
                      </Label>
                      <Input
                        id="product-stock"
                        className={fieldClass}
                        type="number"
                        min="0"
                        step="1"
                        inputMode="numeric"
                        value={formState.stock}
                        onChange={(event) =>
                          setFormState((current) => ({ ...current, stock: event.target.value }))
                        }
                        placeholder="Ej. 20"
                      />
                    </div>
                  </div>
                  <p className="-mt-1.5 text-[10px] leading-3 text-gray-400">
                    Vacío = sin control de inventario.
                  </p>

                  <div className="flex min-h-0 flex-col">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor="product-description" className={labelClass}>
                        Descripción
                      </Label>
                      <span className="text-[10px] font-medium text-gray-400">
                        {formState.description.length} caracteres
                      </span>
                    </div>
                    <Textarea
                      id="product-description"
                      rows={3}
                      className="mt-1 min-h-[60px] flex-1 resize-none rounded-none border-2 border-gray-200 bg-white px-2.5 py-2 text-sm font-medium text-[#09193B] shadow-none placeholder:text-gray-400 focus-visible:border-[#09193B] focus-visible:ring-0"
                      value={formState.description}
                      onChange={(event) =>
                        setFormState((current) => ({
                          ...current,
                          description: event.target.value,
                        }))
                      }
                      placeholder="Ej. Queso mozzarella, pepperoni y salsa de tomate casera."
                    />
                    <p className="mt-1 text-[10px] leading-3 text-gray-400">
                      Ingredientes, porción o lo que lo hace especial.
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-col gap-1.5 border-t-2 border-gray-200 pt-2.5">
                    <p className={labelClass}>Lo que el cliente puede pedir</p>
                    <label className="flex cursor-pointer items-start gap-2 py-1.5">
                      <Checkbox
                        checked={formState.allowSpecialInstructions}
                        onCheckedChange={(checked) =>
                          setFormState((current) => ({
                            ...current,
                            allowSpecialInstructions: checked === true,
                          }))
                        }
                        className={cn(checkboxClass, "mt-0.5")}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2">
                          <span className="text-xs font-black text-[#09193B]">
                            Notas especiales
                          </span>
                          <span
                            className={cn(
                              "shrink-0 border px-1.5 py-0.5 text-[9px] font-black uppercase",
                              formState.allowSpecialInstructions
                                ? "border-[#09193B] bg-[#09193B] text-white"
                                : "border-gray-200 bg-gray-50 text-gray-400"
                            )}
                          >
                            {formState.allowSpecialInstructions ? "Sí" : "No"}
                          </span>
                        </span>
                        <span className="mt-0.5 block text-[10px] leading-4 text-gray-500">
                          Permite cambios como «sin cebolla».
                        </span>
                      </span>
                    </label>
                    <label className="flex cursor-pointer items-start gap-2 py-1.5">
                      <Checkbox
                        checked={formState.acceptsAllergyRequests}
                        onCheckedChange={(checked) =>
                          setFormState((current) => ({
                            ...current,
                            acceptsAllergyRequests: checked === true,
                          }))
                        }
                        className={cn(checkboxClass, "mt-0.5")}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2">
                          <span className="text-xs font-black text-[#09193B]">
                            Avisos de alergia
                          </span>
                          <span
                            className={cn(
                              "shrink-0 border px-1.5 py-0.5 text-[9px] font-black uppercase",
                              formState.acceptsAllergyRequests
                                ? "border-[#09193B] bg-[#09193B] text-white"
                                : "border-gray-200 bg-gray-50 text-gray-400"
                            )}
                          >
                            {formState.acceptsAllergyRequests ? "Sí" : "No"}
                          </span>
                        </span>
                        <span className="mt-0.5 block text-[10px] leading-4 text-gray-500">
                          Solo si puedes atender esas alergias.
                        </span>
                      </span>
                    </label>
                  </div>
                </EditorPanel>
              </div>

              {/* Columna 2: foto y categorías */}
              <div
                className={cn(
                  "min-h-0 min-w-0 flex-col divide-y-2 divide-gray-200",
                  visibilityClass(1)
                )}
              >
                <EditorPanel step={2} title="Foto del producto" className="shrink-0">
                  <input
                    id="product-image-upload"
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={handleFileChange}
                    disabled={uploadingImage}
                  />

                  {formState.image && imagePreviewUrl ? (
                    <div className="flex flex-col gap-2">
                      <div className="relative h-[140px] w-full overflow-hidden border-2 border-gray-200 bg-[#fafafa]">
                        <Image
                          src={imagePreviewUrl}
                          alt={formState.name || "Vista previa del producto"}
                          width={600}
                          height={450}
                          className="h-full w-full object-cover"
                        />
                        {uploadingImage ? (
                          <div className="absolute inset-0 flex items-center justify-center bg-white/75">
                            <Loader2 className="h-5 w-5 animate-spin text-[#EB1902]" />
                          </div>
                        ) : null}
                      </div>
                      <div className="flex gap-2">
                        <label
                          htmlFor="product-image-upload"
                          className={cn(
                            "inline-flex h-9 flex-1 cursor-pointer items-center justify-center gap-1.5 border-2 border-gray-200 bg-white text-[10px] font-black uppercase tracking-wide text-gray-600 transition-colors hover:border-[#09193B] hover:text-[#09193B]",
                            uploadingImage && "pointer-events-none opacity-50"
                          )}
                        >
                          {uploadingImage ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <ImageIcon className="h-4 w-4" />
                          )}
                          Cambiar
                        </label>
                        <Button
                          type="button"
                          variant="outline"
                          className="h-9 rounded-none border-2 border-gray-200 bg-white px-2.5 text-[10px] font-black uppercase tracking-wide text-[#EB1902] shadow-none hover:border-[#EB1902] hover:bg-[#fff3f0]"
                          onClick={() => setFormState((current) => ({ ...current, image: null }))}
                          disabled={uploadingImage}
                        >
                          <Trash2 className="h-4 w-4" />
                          Quitar
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <label
                      htmlFor="product-image-upload"
                      className={cn(
                        "flex h-[184px] w-full cursor-pointer flex-col items-center justify-center border-2 border-dashed border-gray-300 bg-[#fafafa] px-4 text-center transition-colors hover:border-[#09193B] hover:bg-white",
                        uploadingImage && "pointer-events-none opacity-70"
                      )}
                    >
                      {uploadingImage ? (
                        <Loader2 className="h-7 w-7 animate-spin text-[#EB1902]" />
                      ) : (
                        <ImageIcon className="h-7 w-7 text-gray-400" />
                      )}
                      <span className="mt-2 text-xs font-black uppercase tracking-wide text-[#09193B]">
                        {uploadingImage ? "Subiendo imagen..." : "Subir foto"}
                      </span>
                      <span className="mt-1 text-[10px] leading-4 text-gray-500">
                        Haz clic para seleccionar una imagen (JPG, PNG o WebP).
                      </span>
                    </label>
                  )}
                </EditorPanel>

                <EditorPanel
                  step={3}
                  title="Categorías"
                  className="flex-1"
                  bodyClassName="flex flex-col gap-2.5"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <p className={labelClass}>Seleccionadas</p>
                      <span className="text-[10px] text-gray-400">
                        {formState.categories.length} categoría
                        {formState.categories.length === 1 ? "" : "s"}
                      </span>
                    </div>
                    <div className="mt-1.5 flex max-h-[66px] flex-wrap content-start gap-1.5 overflow-y-auto pr-1">
                      {selectedCategories.length > 0 ? (
                        selectedCategories.map((category) => (
                          <button
                            key={category._id}
                            type="button"
                            onClick={() => removeCategory(category._id)}
                            className="inline-flex h-7 max-w-full items-center gap-1 border-2 border-[#09193B] bg-[#09193B] px-2 text-[11px] font-bold text-white"
                            title={`Quitar ${category.title}`}
                          >
                            <span className="truncate">{category.title}</span>
                            <X className="h-3 w-3 shrink-0" />
                          </button>
                        ))
                      ) : (
                        <span className="text-xs text-gray-400">
                          Sin categoría seleccionada
                        </span>
                      )}
                    </div>
                  </div>

                  <Select value="" onValueChange={addCategory} disabled={availableToAdd.length === 0}>
                    <SelectTrigger className="h-9 rounded-none border-2 border-gray-200 bg-white text-xs font-medium text-[#09193B] shadow-none focus:ring-0">
                      <SelectValue
                        placeholder={
                          availableToAdd.length > 0
                            ? "Agregar categoría..."
                            : "Todas las categorías están seleccionadas"
                        }
                      />
                    </SelectTrigger>
                    <SelectContent className="z-[2147483647] rounded-none border-2 border-gray-200 shadow-none">
                      {availableToAdd.map((category) => (
                        <SelectItem
                          key={category._id}
                          value={category._id}
                          className="rounded-none text-xs"
                        >
                          {category.title}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  {!hasCategories ? (
                    <p className="flex items-start gap-1.5 border-l-4 border-[#EB1902] bg-[#fff3f0] px-2 py-1.5 text-[10px] leading-4 text-[#850C22]">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      Sin categoría el producto no aparecerá en el menú.
                    </p>
                  ) : null}

                  <div className="mt-auto border-t border-gray-200 pt-2.5">
                    <Label htmlFor="new-product-category" className={labelClass}>
                      Crear categoría nueva
                    </Label>
                    <div className="mt-1 flex gap-1.5">
                      <Input
                        id="new-product-category"
                        className="h-9 rounded-none border-2 border-gray-200 bg-white px-2 text-xs font-medium text-[#09193B] shadow-none placeholder:text-gray-400 focus-visible:border-[#09193B] focus-visible:ring-0"
                        value={newCategory}
                        onChange={(event) => setNewCategory(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            handleCreateCategory();
                          }
                        }}
                        maxLength={60}
                        placeholder="Ej. Postres"
                        aria-label="Nombre de la nueva categoría"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        className="h-9 shrink-0 rounded-none border-2 border-gray-200 bg-white px-2.5 text-[10px] font-black uppercase tracking-wide text-gray-600 shadow-none hover:border-[#09193B] hover:text-[#09193B]"
                        onClick={handleCreateCategory}
                        disabled={creatingCategory || !newCategory.trim()}
                      >
                        {creatingCategory ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Plus className="h-3.5 w-3.5" />
                        )}
                        Crear
                      </Button>
                    </div>
                  </div>
                </EditorPanel>
              </div>

              {/* Columna 3: personalización y opciones */}
              <div
                className={cn(
                  "min-h-0 min-w-0 flex-col",
                  visibilityClass(2)
                )}
              >
                <EditorPanel
                  step={4}
                  title="Personalización"
                  className="flex-1"
                  bodyClassName="flex flex-col gap-2"
                  headerExtra={
                    <Button
                      type="button"
                      variant="outline"
                      className="h-8 rounded-none border-2 border-gray-200 bg-white px-2 text-[10px] font-black uppercase tracking-wide text-[#09193B] shadow-none hover:border-[#09193B]"
                      onClick={addOptionGroup}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Grupo
                    </Button>
                  }
                >
                  {optionGroups.length === 0 || !activeGroup ? (
                    <div className="flex flex-1 flex-col items-center justify-center border-2 border-dashed border-gray-200 bg-[#fafafa] px-3 py-5 text-center">
                      <Settings className="h-6 w-6 text-gray-300" />
                      <p className="mt-1.5 text-xs font-black text-[#09193B]">
                        Sin opciones de personalización
                      </p>
                      <p className="mt-1 text-[10px] leading-4 text-gray-500">
                        Usa el botón &quot;Grupo&quot; para agregar tamaños, extras o ingredientes.
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Select value={activeGroup._key} onValueChange={setActiveGroupKey}>
                          <SelectTrigger className="h-9 min-w-0 flex-1 rounded-none border-2 border-gray-200 bg-white text-xs font-bold text-[#09193B] shadow-none focus:ring-0">
                            <SelectValue placeholder="Selecciona un grupo" />
                          </SelectTrigger>
                          <SelectContent className="z-[2147483647] rounded-none border-2 border-gray-200 shadow-none">
                            {optionGroups.map((group, index) => (
                              <SelectItem
                                key={group._key}
                                value={group._key}
                                className="rounded-none text-xs"
                              >
                                {index + 1}. {group.title.trim() || "Grupo sin nombre"}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className="h-9 w-9 shrink-0 rounded-none border-2 border-gray-200 bg-white text-[#EB1902] shadow-none hover:border-[#EB1902] hover:bg-[#fff3f0]"
                          onClick={() => removeOptionGroup(activeGroupIndex)}
                          aria-label="Eliminar grupo de opciones"
                          title="Eliminar grupo"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>

                      <div className="grid shrink-0 grid-cols-2 gap-2">
                        <div>
                          <Label
                            htmlFor={`group-title-${activeGroupIndex}`}
                            className={labelClass}
                          >
                            Nombre del grupo
                          </Label>
                          <Input
                            id={`group-title-${activeGroupIndex}`}
                            className={compactFieldClass}
                            value={activeGroup.title}
                            onChange={(event) =>
                              updateGroup(activeGroupIndex, (current) => ({
                                ...current,
                                title: event.target.value,
                              }))
                            }
                            placeholder="Ej. Tamaño"
                          />
                        </div>
                        <div>
                          <Label
                            htmlFor={`group-description-${activeGroupIndex}`}
                            className={labelClass}
                          >
                            Descripción
                          </Label>
                          <Input
                            id={`group-description-${activeGroupIndex}`}
                            className={compactFieldClass}
                            value={activeGroup.description || ""}
                            onChange={(event) =>
                              updateGroup(activeGroupIndex, (current) => ({
                                ...current,
                                description: event.target.value,
                              }))
                            }
                            placeholder="Ej. Elige una"
                          />
                        </div>
                      </div>

                      <div className="grid shrink-0 grid-cols-2 gap-2">
                        <div>
                          <Label
                            htmlFor={`group-selection-${activeGroupIndex}`}
                            className={labelClass}
                          >
                            Selección
                          </Label>
                          <Select
                            value={activeGroup.selectionType}
                            onValueChange={(value: "single" | "multiple") =>
                              changeSelectionType(value)
                            }
                          >
                            <SelectTrigger
                              id={`group-selection-${activeGroupIndex}`}
                              className="mt-1 h-9 rounded-none border-2 border-gray-200 bg-white text-xs font-medium text-[#09193B] shadow-none focus:ring-0"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent className="z-[2147483647] rounded-none border-2 border-gray-200 shadow-none">
                              <SelectItem value="single" className="rounded-none text-xs">
                                Una sola opción
                              </SelectItem>
                              <SelectItem value="multiple" className="rounded-none text-xs">
                                Varias opciones
                              </SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <label className="flex cursor-pointer items-start gap-2 self-end px-1 py-1.5">
                          <Checkbox
                            id={`group-required-${activeGroupIndex}`}
                            checked={activeGroup.required}
                            onCheckedChange={(checked) =>
                              updateGroup(activeGroupIndex, (current) => ({
                                ...current,
                                required: Boolean(checked),
                              }))
                            }
                            className={cn(checkboxClass, "mt-0.5")}
                          />
                          <span>
                            <span className="block text-xs font-black text-[#09193B]">
                              Obligatorio
                            </span>
                            <span className="block text-[10px] leading-3 text-gray-500">
                              El cliente debe elegir
                            </span>
                          </span>
                        </label>
                      </div>

                      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-gray-200 pt-2">
                        <p
                          className={labelClass}
                          title="Arrastra las opciones desde el ícono de la izquierda para cambiar el orden."
                        >
                          Opciones ({activeGroup.options.length})
                        </p>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 rounded-none border-2 border-gray-200 bg-white px-2 text-[10px] font-black uppercase tracking-wide text-gray-600 shadow-none hover:border-[#09193B] hover:text-[#09193B]"
                          onClick={() => addOption(activeGroupIndex)}
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Opción
                        </Button>
                      </div>

                      {hasIncompleteOptions ? (
                        <p className="flex shrink-0 items-start gap-1.5 border-l-4 border-[#EB1902] bg-[#fff3f0] px-2 py-1.5 text-[10px] leading-4 text-[#850C22]">
                          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          Escribe el nombre de cada opción antes de guardar.
                        </p>
                      ) : null}

                      {activeGroup.options.length === 0 ? (
                        <p className="border-2 border-dashed border-gray-200 bg-[#fafafa] px-2 py-3 text-center text-[10px] leading-4 text-gray-500">
                          Agrega al menos una opción para que el cliente pueda elegir.
                        </p>
                      ) : (
                        <div className="min-h-0 flex-1 overflow-y-auto pr-1">
                          <DragDropContext onDragEnd={handleOptionDragEnd}>
                            <Droppable droppableId="product-option-list">
                              {(droppableProvided) => (
                                <div
                                  ref={droppableProvided.innerRef}
                                  {...droppableProvided.droppableProps}
                                  className="flex flex-col gap-1.5"
                                >
                                  <div className="grid shrink-0 grid-cols-[18px_minmax(0,1fr)_60px_44px_24px] items-center gap-1 px-0.5 text-[9px] font-black uppercase tracking-wide text-gray-400">
                            <span className="flex justify-center" title="Arrastra para reordenar">
                              <GripVertical className="h-3 w-3" />
                            </span>
                            <span>Nombre</span>
                            <span>Costo</span>
                            <span
                              className="text-center tracking-normal"
                              title="Seleccionada por defecto"
                            >
                              Por def.
                            </span>
                            <span />
                          </div>
                          {activeGroup.options.map((option, optionIndex) => (
                            <Draggable
                              key={option._key}
                              draggableId={option._key}
                              index={optionIndex}
                            >
                              {(draggableProvided, snapshot) => (
                                <div
                                  ref={draggableProvided.innerRef}
                                  {...draggableProvided.draggableProps}
                                  className={cn(
                                    "grid shrink-0 grid-cols-[18px_minmax(0,1fr)_60px_44px_24px] items-center gap-1 bg-white",
                                    snapshot.isDragging &&
                                      "z-20 shadow-[0_10px_24px_rgba(9,25,59,0.18)] ring-2 ring-[#09193B]"
                                  )}
                                >
                                  <span
                                    {...(draggableProvided.dragHandleProps ?? {})}
                                    className="flex h-9 w-[18px] cursor-grab items-center justify-center rounded-none text-gray-400 outline-none hover:text-[#09193B] focus-visible:ring-2 focus-visible:ring-[#09193B] active:cursor-grabbing"
                                    aria-label={`Reordenar opción ${optionIndex + 1}`}
                                    title="Arrastra para reordenar o usa espacio y flechas del teclado"
                                  >
                                    <GripVertical className="h-3.5 w-3.5" />
                                  </span>
                              <Input
                                className="h-9 rounded-none border-2 border-gray-200 bg-white px-2 text-xs font-medium text-[#09193B] shadow-none placeholder:text-gray-400 focus-visible:border-[#09193B] focus-visible:ring-0"
                                value={option.label}
                                onChange={(event) =>
                                  updateOption(activeGroupIndex, optionIndex, {
                                    label: event.target.value,
                                  })
                                }
                                placeholder="Ej. Grande"
                                aria-label={`Nombre de la opción ${optionIndex + 1}`}
                              />
                              <div className="relative">
                                <span className="pointer-events-none absolute left-1 top-1/2 -translate-y-1/2 text-[9px] font-black text-gray-400">
                                  +$
                                </span>
                                <Input
                                  className="h-9 rounded-none border-2 border-gray-200 bg-white pl-5 pr-0.5 text-[11px] font-medium text-[#09193B] shadow-none focus-visible:border-[#09193B] focus-visible:ring-0"
                                  type="number"
                                  step="0.01"
                                  inputMode="decimal"
                                  value={option.priceDelta}
                                  onChange={(event) =>
                                    updateOption(activeGroupIndex, optionIndex, {
                                      priceDelta: Number(event.target.value) || 0,
                                    })
                                  }
                                  aria-label={`Costo extra de la opción ${optionIndex + 1}`}
                                />
                              </div>
                              <div className="flex justify-center">
                                <Checkbox
                                  checked={option.isDefault}
                                  onCheckedChange={(checked) =>
                                    updateOption(activeGroupIndex, optionIndex, {
                                      isDefault: Boolean(checked),
                                    })
                                  }
                                  className={checkboxClass}
                                  aria-label={`Opción ${optionIndex + 1} seleccionada por defecto`}
                                  title="Seleccionada por defecto"
                                />
                              </div>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className="h-9 w-6 rounded-none text-[#EB1902] shadow-none hover:bg-[#fff3f0]"
                                    onClick={() => removeOption(activeGroupIndex, optionIndex)}
                                    aria-label={`Eliminar opción ${optionIndex + 1}`}
                                    title="Eliminar opción"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                </div>
                              )}
                            </Draggable>
                          ))}
                                  {droppableProvided.placeholder}
                                </div>
                              )}
                            </Droppable>
                          </DragDropContext>
                        </div>
                      )}
                    </>
                  )}

                  {activeGroup ? (
                    <div className="-mx-4 -mb-4 shrink-0 border-t-2 border-gray-200 bg-[#f7f8fb] px-4 py-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[0.12em] text-[#09193B]">
                          <Eye className="h-3 w-3" />
                          Vista del cliente
                        </p>
                        <span className="shrink-0 text-[9px] font-bold text-gray-500">
                          {activeGroup.required ? "Obligatorio" : "Opcional"} ·{" "}
                          {activeGroup.selectionType === "single" ? "elige 1" : "elige varias"}
                        </span>
                      </div>
                      <div className="mt-2">
                        <p className="truncate text-xs font-black text-[#09193B]">
                          {activeGroup.title.trim() || "Nombre del grupo"}
                        </p>
                        {activeGroup.description?.trim() ? (
                          <p className="truncate text-[10px] text-gray-500">
                            {activeGroup.description}
                          </p>
                        ) : null}
                        {activeGroup.options.length === 0 ? (
                          <p className="mt-1 text-[10px] italic text-gray-400">
                            Agrega opciones para ver cómo las verá el cliente.
                          </p>
                        ) : (
                          <div className="mt-1.5 flex flex-col gap-1">
                            {activeGroup.options.slice(0, 2).map((option) => {
                              const selected = previewSelectedOptionKeys.includes(option._key);
                              const delta = Number(option.priceDelta) || 0;
                              return (
                                <div key={option._key} className="flex items-center gap-1.5">
                                  {activeGroup.selectionType === "single" ? (
                                    <span
                                      className={cn(
                                        "flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border-2",
                                        selected
                                          ? "border-[#09193B]"
                                          : "border-gray-300 bg-white"
                                      )}
                                    >
                                      {selected ? (
                                        <span className="h-1.5 w-1.5 rounded-full bg-[#09193B]" />
                                      ) : null}
                                    </span>
                                  ) : (
                                    <span
                                      className={cn(
                                        "flex h-3.5 w-3.5 shrink-0 items-center justify-center border-2",
                                        selected
                                          ? "border-[#09193B] bg-[#09193B] text-white"
                                          : "border-gray-300 bg-white"
                                      )}
                                    >
                                      {selected ? <Check className="h-2.5 w-2.5" /> : null}
                                    </span>
                                  )}
                                  <span
                                    className={cn(
                                      "min-w-0 flex-1 truncate text-[11px]",
                                      option.label.trim()
                                        ? "font-medium text-[#09193B]"
                                        : "italic text-gray-400"
                                    )}
                                  >
                                    {option.label.trim() || "Opción sin nombre"}
                                  </span>
                                  {delta > 0 ? (
                                    <span className="shrink-0 text-[10px] font-black text-[#09193B]">
                                      +{formatCurrency(delta)}
                                    </span>
                                  ) : null}
                                </div>
                              );
                            })}
                            {activeGroup.options.length > 2 ? (
                              <p className="text-[9px] font-medium text-gray-400">
                                +{activeGroup.options.length - 2} opción
                                {activeGroup.options.length - 2 === 1 ? "" : "es"} más
                              </p>
                            ) : null}
                          </div>
                        )}
                      </div>
                    </div>
                  ) : null}
                </EditorPanel>
              </div>

              {/* Columna 4: vista previa */}
              <div
                className={cn(
                  "min-h-0 min-w-0 flex-col",
                  visibilityClass(3)
                )}
              >
                <EditorPanel
                  title="Vista previa"
                  className="flex-1"
                  bodyClassName="flex flex-col gap-2"
                  headerExtra={
                    <DashboardStatusPill tone="neutral" className="px-1.5 py-0 text-[9px]">
                      Cliente
                    </DashboardStatusPill>
                  }
                >
                  <div className="relative h-[140px] w-full shrink-0 overflow-hidden border-2 border-gray-200 bg-[#fafafa]">
                    {imagePreviewUrl ? (
                      <Image
                        src={imagePreviewUrl}
                        alt={formState.name || "Vista previa del producto"}
                        width={600}
                        height={450}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center text-gray-400">
                        <Package className="h-7 w-7" />
                        <p className="mt-1 text-[9px] font-black uppercase tracking-wide text-gray-400">
                          Sin foto
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="min-w-0">
                    <p className="line-clamp-1 text-sm font-black tracking-tight text-[#09193B]">
                      {formState.name.trim() || "Nombre del producto"}
                    </p>
                    <p className="text-base font-black text-[#09193B]">
                      {hasValidPrice ? formatCurrency(numericPrice) : "$0.00"}
                    </p>
                    <p
                      className={cn(
                        "mt-0.5 line-clamp-2 text-xs leading-4",
                        formState.description.trim() ? "text-gray-500" : "italic text-gray-400"
                      )}
                    >
                      {formState.description.trim() ||
                        "Agrega una descripción para que el cliente sepa qué incluye."}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-1">
                    {selectedCategories.length > 0 ? (
                      selectedCategories.map((category) => (
                        <span
                          key={category._id}
                          className="inline-flex max-w-full items-center truncate border border-gray-200 bg-[#fafafa] px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide text-gray-600"
                        >
                          {category.title}
                        </span>
                      ))
                    ) : (
                      <span className="text-[10px] text-gray-400">Sin categoría</span>
                    )}
                    {optionGroups.length > 0 ? (
                      <span className="inline-flex items-center border border-[#09193B]/15 bg-[#f7f8fb] px-1.5 py-0.5 text-[9px] font-bold text-[#09193B]">
                        {optionGroups.length} grupo{optionGroups.length === 1 ? "" : "s"} ·{" "}
                        {totalOptions} opci{totalOptions === 1 ? "ón" : "ones"}
                      </span>
                    ) : null}
                  </div>

                  <div className="mt-auto border-t border-gray-200 pt-2">
                    <p className="text-[9px] font-black uppercase tracking-[0.12em] text-gray-400">
                      Revisa antes de guardar
                    </p>
                    <ul className="mt-1.5 space-y-1 text-[11px]">
                      {[
                        { ok: hasName, label: "Nombre del producto", optional: false },
                        { ok: hasValidPrice, label: "Precio mayor a cero", optional: false },
                        { ok: Boolean(formState.image), label: "Foto del producto", optional: true },
                        { ok: hasCategories, label: "Al menos una categoría", optional: false },
                        { ok: !hasIncompleteOptions, label: "Todas las opciones tienen nombre", optional: false },
                      ].map((item) => (
                        <li key={item.label} className="flex items-center gap-1.5">
                          {item.ok ? (
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#09193B]" />
                          ) : (
                            <AlertCircle
                              className={cn(
                                "h-3.5 w-3.5 shrink-0",
                                item.optional ? "text-gray-300" : "text-[#EB1902]"
                              )}
                            />
                          )}
                          <span className={item.ok ? "font-medium text-[#09193B]" : "text-gray-500"}>
                            {item.label}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <p className="flex shrink-0 items-start gap-1.5 border-t border-gray-200 pt-2 text-[9px] leading-3 text-gray-500">
                    <Info className="mt-px h-3 w-3 shrink-0 text-gray-400" />
                    {editingProductId
                      ? "Al guardar, los cambios se envían para aprobación antes de publicarse."
                      : "El producto se envía a revisión antes de aparecer en el menú."}
                  </p>
                </EditorPanel>
              </div>
            </div>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
}
