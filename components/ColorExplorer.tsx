
import React, { useState } from 'react';
import { WardrobeItem } from '../types';

interface ColorExplorerProps {
  items: WardrobeItem[];
  onDelete: (id: string) => void;
}

export const ColorExplorer: React.FC<ColorExplorerProps> = ({ items, onDelete }) => {
  const [chosenFamily, setSelectedFamily] = useState<string | null>(null);

  const families = Array.from(new Set(items.map(i => i.colorFamily)));
  // Falls back to everything once the last item of the chosen color is removed.
  const selectedFamily = chosenFamily && families.includes(chosenFamily) ? chosenFamily : null;
  const filteredItems = selectedFamily 
    ? items.filter(i => i.colorFamily === selectedFamily)
    : items;

  return (
    <div className="py-8 space-y-8 animate-in fade-in duration-500">
      <div>
        <h1 className="text-3xl font-bold text-white tracking-tight">Colors</h1>
        <p className="text-slate-300 mt-2">{filteredItems.length} {filteredItems.length === 1 ? 'item' : 'items'} in {selectedFamily ?? 'every color'}</p>
        <div className="flex flex-wrap gap-2 mt-6">
          <button
            onClick={() => setSelectedFamily(null)}
            className={`px-4 py-2 rounded-full text-sm font-medium transition-all ${
              selectedFamily === null ? 'bg-white text-slate-950 shadow-md' : 'bg-white/5 text-slate-200 border border-white/10 hover:border-cyan-300/40'
            }`}
          >
            All
          </button>
          {families.map(family => (
            <button
              key={family}
              onClick={() => setSelectedFamily(family)}
              className={`px-4 py-2 rounded-full text-sm font-medium transition-all ${
                selectedFamily === family ? 'bg-white text-slate-950 shadow-md' : 'bg-white/5 text-slate-200 border border-white/10 hover:border-cyan-300/40'
              }`}
            >
              {family}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {filteredItems.map(item => (
          <div key={item.id} className="group bg-white/90 backdrop-blur-xl rounded-[2rem] overflow-hidden border border-white/20 shadow-[0_24px_70px_rgba(15,23,42,0.18)] hover:-translate-y-1 hover:shadow-[0_32px_90px_rgba(15,23,42,0.24)] transition-all">
            <div className="relative h-48">
              <div 
                className="absolute inset-0 flex items-center justify-center"
                style={{ backgroundColor: item.dominantColorHex }}
              >
                {item.imageUrl.startsWith('data:image/') && (
                  <img src={item.imageUrl} alt="" className="h-full w-full object-contain" />
                )}
              </div>
              <div className="absolute top-4 left-4 bg-white/90 backdrop-blur-sm px-2 py-1 rounded-full text-[10px] font-bold text-slate-900 shadow-sm uppercase">
                {item.category}
              </div>
              <button
                type="button"
                onClick={() => {
                  if (confirm(`Remove ${item.colorName} ${item.subcategory} from your closet?`)) onDelete(item.id);
                }}
                aria-label={`Remove ${item.colorName} ${item.subcategory}`}
                className="absolute top-3 right-3 rounded-full bg-white/90 px-3 py-1 text-xs font-bold text-slate-700 hover:text-red-600"
              >
                Remove
              </button>
            </div>
            <div className="p-5">
              <div className="flex justify-between items-start mb-2">
                <div>
                  <h4 className="text-lg font-bold text-slate-900 capitalize">{item.colorName} {item.subcategory}</h4>
                  <p className="text-sm text-slate-500 font-medium">{item.brand !== 'Unknown' ? item.brand : 'No brand'}</p>
                </div>
              </div>
              <p className="flex items-center gap-2 text-sm text-slate-600">
                <span className="h-4 w-4 rounded-full border border-slate-200" style={{ backgroundColor: item.dominantColorHex }} />
                {item.colorFamily}, <span>{item.patternType}</span>
              </p>
            </div>
          </div>
        ))}
      </div>

      {filteredItems.length === 0 && (
        <div className="rounded-[2rem] border border-dashed border-white/15 bg-white/5 backdrop-blur-xl p-12 text-center">
          <p className="text-lg font-bold text-white">No clothes here yet.</p>
          <p className="text-sm text-slate-400 mt-2">Add some and they will show up by color.</p>
        </div>
      )}
    </div>
  );
};
