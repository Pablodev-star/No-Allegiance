import type { WeatherType } from '@/render/Environment';

/**
 * Next hour's weather: a small Markov chain so fronts build up and clear
 * naturally (cloud before rain, storms tail off into rain, fog only at dawn).
 */
export function nextWeather(w: WeatherType, hour: number, rand: () => number): WeatherType {
  const dawn = hour > 4 && hour < 9;
  const r = rand();
  switch (w) {
    case 'clear':
      return dawn && r < 0.3 ? 'fog' : r < 0.55 ? 'clear' : 'cloudy';
    case 'cloudy':
      return r < 0.35 ? 'clear' : r < 0.6 ? 'cloudy' : r < 0.92 ? 'rain' : 'storm';
    case 'rain':
      return r < 0.3 ? 'cloudy' : r < 0.7 ? 'rain' : 'storm';
    case 'storm':
      return r < 0.65 ? 'rain' : 'storm';
    case 'fog':
      return dawn && r < 0.5 ? 'fog' : r < 0.8 ? 'clear' : 'cloudy';
  }
}
