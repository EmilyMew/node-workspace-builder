import Package from './Package';

export default interface Pack {
  dir: string;
  pkg: Package;
  watched: boolean;
}
