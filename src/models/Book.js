import mongoose from "mongoose";

const bookSchema = new mongoose.Schema(
  {
    userId: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    author: {
      type: String,
      required: true,
      trim: true,
    },
    publisher: {
      type: String,
      trim: true,
      default: "",
    },
    seriesName: {
      type: String,
      trim: true,
      default: "",
    },
    seriesNumber: {
      type: Number,
      min: 1,
      default: null,
    },
    totalPages: {
      type: Number,
      required: true,
      min: 1,
    },
    status: {
      type: String,
      enum: ["tbr", "reading", "finished"],
      default: "tbr",
    },
    currentPage: {
      type: Number,
      default: 0,
      min: 0,
    },
    thumbnail: {
      type: String,
      trim: true,
      default: "",
    },
    googleBookId: {
      type: String,
      trim: true,
      default: "",
    },
    catalogBookId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CatalogBook",
      default: null,
    },
    startedAt: {
      type: Date,
      default: null,
    },
    lastReadAt: {
      type: Date,
      default: null,
    },
    finishedAt: {
      type: Date,
      default: null,
    },
    rating: {
      type: Number,
      min: 1,
      max: 5,
      default: null,
    },
    globalFeeling: {
      type: String,
      trim: true,
      default: "",
    },
    notesSummary: {
      type: String,
      trim: true,
      default: "",
    },
    notesSummaryStatus: {
      type: String,
      enum: ["", "saved", "dismissed"],
      default: "",
    },
    notesSummaryGeneratedAt: {
      type: Date,
      default: null,
    },
    directory: { type: mongoose.Schema.Types.Mixed, select: false },
    readingSettings: {
      autoDiscover: { type: Boolean, default: false },
      trackPov: { type: Boolean, default: false },
      trackTimeline: { type: Boolean, default: false },
      voiceLanguage: { type: String, enum: ["en-US", "fr-FR"], default: undefined },
    },
    isFeatured: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

bookSchema.index({ userId: 1, createdAt: 1 });
bookSchema.index({ userId: 1, status: 1, lastReadAt: -1 });

export const Book = mongoose.model("Book", bookSchema);
