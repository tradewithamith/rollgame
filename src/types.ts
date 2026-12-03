export interface PhotoSlotConfig {
  xPct: number;
  yPct: number;
  widthPct: number;
  heightPct: number;
  shape: 'circle' | 'rounded' | 'square';
  borderWidth: number;
  borderColor: string;
}

export interface NameSlotConfig {
  xPct: number;
  yPct: number;
  widthPct: number;
  fontSizePct: number;
  color: string;
  align: 'left' | 'center' | 'right';
  fontWeight: 600 | 700 | 800;
  bgEnabled: boolean;
  bgColor: string;
}

export interface TemplatePlacementConfig {
  sampleImageUrl?: string;
  photo: PhotoSlotConfig;
  name: NameSlotConfig;
}

export interface CustomTemplateGame {
  id: string;
  slug: string;
  title: string;
  hashtag: string;
  coverImage: string;
  published: boolean;
  basePlays: number;
  releaseOrder: number;
  createdAt: string;
  updatedAt: string;
  templatePlacement: TemplatePlacementConfig;
  resultImages: string[];
}

export interface AdminGameDraftPayload {
  title: string;
  hashtag: string;
  coverImage: string;
  published: boolean;
  basePlays?: number;
  templatePlacement: TemplatePlacementConfig;
  resultImages: string[];
}
