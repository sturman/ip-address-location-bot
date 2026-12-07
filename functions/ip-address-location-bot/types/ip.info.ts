/**
 * Response of the free ipwhois.io endpoint (`https://ipwho.is/<ip>`).
 * See https://ipwhois.io/documentation
 *
 * On an application-level error (invalid IP, reserved range) the API still answers
 * HTTP 200, with `success: false` and a `message`; the location fields are then absent.
 */
export interface IpInfo {
  ip: string;
  success: boolean;
  message?: string;
  type?: 'IPv4' | 'IPv6';
  continent?: string;
  continent_code?: string;
  country?: string;
  country_code?: string;
  region?: string;
  region_code?: string;
  city?: string;
  latitude?: number;
  longitude?: number;
  is_eu?: boolean;
  postal?: string;
  calling_code?: string;
  capital?: string;
  borders?: string;
  flag?: {
    img: string;
    emoji: string;
    emoji_unicode: string;
  };
  connection?: {
    asn: number;
    org: string;
    isp: string;
    domain: string;
  };
  timezone?: {
    id: string;
    abbr: string;
    is_dst: boolean;
    offset: number;
    utc: string;
    current_time?: string;
  };
}
