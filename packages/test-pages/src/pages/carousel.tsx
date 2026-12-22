import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from "@bluevoid/ui"

import { TestSection } from "../layout"

const SLIDES = [
  { label: "Slide 1", className: "bg-blue-500/20" },
  { label: "Slide 2", className: "bg-emerald-500/20" },
  { label: "Slide 3", className: "bg-amber-500/20" },
  { label: "Slide 4", className: "bg-rose-500/20" },
]

export default function TestCarousel() {
  return (
    <div className="flex flex-col gap-6">
      <TestSection title="Horizontal — looping, arrows navigate">
        <Carousel opts={{ loop: true }} className="w-full max-w-sm">
          <CarouselContent>
            {SLIDES.map((slide) => (
              <CarouselItem key={slide.label}>
                <div className="p-1">
                  <div
                    className={`flex aspect-video items-center justify-center rounded-md border text-sm font-medium ${slide.className}`}
                  >
                    {slide.label}
                  </div>
                </div>
              </CarouselItem>
            ))}
          </CarouselContent>
          <CarouselPrevious />
          <CarouselNext />
        </Carousel>
        <p className="text-xs text-muted-foreground">
          Drag / swipe or use the arrows — embla powers the scrolling, the
          component forwards embla&apos;s options via the opts prop.
        </p>
      </TestSection>
    </div>
  )
}