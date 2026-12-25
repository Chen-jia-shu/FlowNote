use crate::data_lock::{atomic_bytes,unique_token};
use serde::{Serialize,Deserialize};
use sha2::{Digest,Sha256};
use std::{collections::BTreeSet,fs,io::{Read,Write},path::{Path,PathBuf,Component}};
#[derive(Serialize,Deserialize,Clone,Debug)]
#[serde(rename_all="camelCase")]
pub struct Entry{pub path:String,pub sha256:String,pub size:u64}
#[derive(Serialize,Deserialize,Clone)]
#[serde(rename_all="camelCase")]
pub struct Manifest{pub schema_version:u32,pub files:Vec<Entry>,pub missing_references:Vec<String>}
fn hash_file(path:&Path)->Result<(String,u64),String>{
 let mut input=fs::File::open(path).map_err(|e|e.to_string())?;
 let mut h=Sha256::new();let mut n=0u64;let mut buf=[0u8;65536];
 loop{let got=input.read(&mut buf).map_err(|e|e.to_string())?;if got==0{break}h.update(&buf[..got]);n+=got as u64;}
 Ok((format!("{:x}",h.finalize()),n))
}
fn safe_rel(p:&str)->Result<PathBuf,String>{
 if p.contains('\\')||p.contains(':')||p.starts_with('/')||p.is_empty(){return Err("Invalid snapshot path".into())}
 let v=PathBuf::from(p);
 if v.components().any(|c|!matches!(c,Component::Normal(_))){return Err("Invalid snapshot component".into())}
 let first=p.split('/').next().unwrap_or("");
 if !["daily","projects","assets","fonts",".flownote"].contains(&first){return Err("Unsupported snapshot path".into())}
 if p.starts_with(".flownote/backups/")||p.contains("/.write-lock"){return Err("Snapshot contains runtime files".into())}
 Ok(v)
}
fn list_tree(root:&Path,dir:&Path,out:&mut Vec<PathBuf>)->Result<(),String>{
 if !dir.exists(){return Ok(())}
 for e in fs::read_dir(dir).map_err(|e|e.to_string())?{
  let e=e.map_err(|e|e.to_string())?;let p=e.path();let ft=e.file_type().map_err(|e|e.to_string())?;
  if ft.is_symlink(){return Err(format!("Backup skipped unsafe symlink: {}",p.display()))}
  if p.file_name().and_then(|n|n.to_str()).unwrap_or("").starts_with(".flownote-tmp-"){continue}
  if !fs::canonicalize(&p).map_err(|e|e.to_string())?.starts_with(root){return Err("Path outside data directory".into())}
  if ft.is_dir(){list_tree(root,&p,out)?}else if ft.is_file(){out.push(p)}
 } Ok(())
}
fn object_dir(backups:&Path)->PathBuf{backups.join(".objects")}
fn make_object(src:&Path,objects:&Path)->Result<(String,u64),String>{
 fs::create_dir_all(objects).map_err(|e|e.to_string())?;
 let tmp=objects.join(format!(".pending-{}",unique_token()));
 let result=(||{
  let mut input=fs::File::open(src).map_err(|e|e.to_string())?;
  let mut out=fs::OpenOptions::new().write(true).create_new(true).open(&tmp).map_err(|e|e.to_string())?;
  let mut h=Sha256::new();let mut size=0u64;let mut buf=[0;65536];
  loop{let n=input.read(&mut buf).map_err(|e|e.to_string())?;if n==0{break}h.update(&buf[..n]);out.write_all(&buf[..n]).map_err(|e|e.to_string())?;size+=n as u64;}
  out.sync_all().map_err(|e|e.to_string())?;drop(out);
  let hash=format!("{:x}",h.finalize());let target=objects.join(&hash);
  if target.exists(){
   if hash_file(&target)?!=(hash.clone(),size){return Err(format!("Corrupt existing object {}",hash))}
   fs::remove_file(&tmp).map_err(|e|e.to_string())?;
  }else{fs::rename(&tmp,&target).map_err(|e|e.to_string())?;}
  Ok((hash,size))
 })();
 if result.is_err(){let _=fs::remove_file(tmp);}result
}
fn asset_refs(text:&str)->BTreeSet<String>{
 let mut r=BTreeSet::new();
 for prefix in ["](assets/","](./assets/","src=\"assets/","src='assets/","href=\"assets/","href='assets/","\"assets/"]{
  for (at,_) in text.match_indices(prefix){
   let tail=&text[at+prefix.len()..];
   let end=tail.find(|c:char|matches!(c,')'|'"'|'\''|'<'|'>'|'\n'|'\r')).unwrap_or(tail.len());
   let rel=format!("assets/{}",tail[..end].trim());
   if rel.len()>7&&safe_rel(&rel).is_ok(){r.insert(rel);}
  }
 }r
}
fn missing_refs(root:&Path,entries:&[Entry])->Vec<String>{
 let paths:BTreeSet<&str>=entries.iter().map(|e|e.path.as_str()).collect();let mut missing=BTreeSet::new();
 for e in entries.iter().filter(|e|e.path.ends_with(".md")||e.path.ends_with(".json")){
  if e.path.starts_with("assets/")||e.path.starts_with("fonts/"){continue}
  if let Ok(s)=fs::read_to_string(root.join(&e.path)){
   for r in asset_refs(&s){if !paths.contains(r.as_str()){missing.insert(r);}}
  }
 }missing.into_iter().collect()
}
pub fn read_manifest(snap:&Path)->Result<Manifest,String>{
 let m:Manifest=serde_json::from_str(&fs::read_to_string(snap.join("manifest.json")).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;
 if m.schema_version!=2{return Err("Unsupported snapshot version".into())}
 let mut seen=BTreeSet::new();
 for e in &m.files{
  safe_rel(&e.path)?;
  if e.sha256.len()!=64||!e.sha256.bytes().all(|b|b.is_ascii_hexdigit()&&!b.is_ascii_uppercase())||!seen.insert(&e.path){return Err("Invalid snapshot manifest".into())}
 }
 Ok(m)
}
pub fn create(root:&Path,backups:&Path,name:&str)->Result<Manifest,String>{
 let canonical=fs::canonicalize(root).map_err(|e|e.to_string())?;
 let mut paths=Vec::new();
 for sub in ["daily","projects","assets","fonts",".flownote/trash",".flownote/conflicts"]{list_tree(&canonical,&canonical.join(sub),&mut paths)?;}
 for e in fs::read_dir(canonical.join(".flownote")).map_err(|e|e.to_string())?{
  let e=e.map_err(|e|e.to_string())?;let p=e.path();let n=e.file_name().to_string_lossy().to_string();
  if e.file_type().map_err(|e|e.to_string())?.is_file()&&!n.starts_with('.')&&!n.ends_with(".tmp"){paths.push(p)}
 }
 paths.sort();paths.dedup();let objects=object_dir(backups);let mut files=Vec::new();
 for source in paths{
  let rel=source.strip_prefix(&canonical).map_err(|e|e.to_string())?.to_string_lossy().replace('\\',"/");safe_rel(&rel)?;
  let (sha256,size)=make_object(&source,&objects)?;
  files.push(Entry{path:rel,sha256,size});
 }
 let missing_references=missing_refs(&canonical,&files);
 let manifest=Manifest{schema_version:2,files,missing_references};
 let stage=backups.join(format!(".pending-{}",unique_token()));fs::create_dir_all(&stage).map_err(|e|e.to_string())?;
 atomic_bytes(&stage.join("manifest.json"),&serde_json::to_vec_pretty(&manifest).map_err(|e|e.to_string())?)?;
 let final_path=backups.join(name);
 if final_path.exists(){return Err("Snapshot already exists".into())}
 fs::rename(&stage,&final_path).map_err(|e|e.to_string())?;
 Ok(manifest)
}
pub fn verify(backups:&Path,snap:&Path)->Result<Manifest,String>{
 let m=read_manifest(snap)?;let objects=object_dir(backups);
 if !m.missing_references.is_empty(){return Err(format!("Snapshot has {} missing asset references",m.missing_references.len()))}
 for e in &m.files{
  let h=hash_file(&objects.join(&e.sha256))?;
  if h!=(e.sha256.clone(),e.size){return Err(format!("Checksum mismatch: {}",e.path))}
 }
 Ok(m)
}
pub fn restore(backups:&Path,snap:&Path,destination:&Path)->Result<Manifest,String>{
 let m=verify(backups,snap)?;
 if destination.exists(){return Err("Restore target already exists".into())}
 let parent=destination.parent().ok_or("Missing restore parent")?;
 let stage=parent.join(format!(".flownote-restore-pending-{}",unique_token()));fs::create_dir(&stage).map_err(|e|e.to_string())?;
 for e in &m.files{
  let p=stage.join(safe_rel(&e.path)?);
  fs::create_dir_all(p.parent().ok_or("Missing parent")?).map_err(|e|e.to_string())?;
  fs::copy(object_dir(backups).join(&e.sha256),&p).map_err(|e|e.to_string())?;
  if hash_file(&p)?!=(e.sha256.clone(),e.size){return Err("Restored checksum mismatch; original unchanged".into())}
 }
 if !missing_refs(&stage,&m.files).is_empty(){return Err("Restored references incomplete; original unchanged".into())}
 if destination.exists(){return Err("Restore target appeared; original unchanged".into())}
 fs::rename(&stage,destination).map_err(|e|e.to_string())?;
 Ok(m)
}
#[cfg(test)]
mod tests{
 use super::*;
 #[test] fn snapshot_dedups_restores_and_refuses_corruption(){
  let root=std::env::temp_dir().join(format!("flownote-bak-{}",unique_token()));fs::create_dir_all(root.join("assets")).unwrap();fs::create_dir_all(root.join("projects")).unwrap();fs::create_dir_all(root.join(".flownote")).unwrap();
  fs::write(root.join("assets/a.png"),b"same image").unwrap();fs::write(root.join("assets/b.png"),b"same image").unwrap();fs::write(root.join("projects/a.md"),"![a](assets/a.png)\n![b](assets/b.png)").unwrap();
  let backs=root.join(".flownote/backups");let m=create(&root,&backs,"first").unwrap();assert!(m.missing_references.is_empty());
  let n=fs::read_dir(object_dir(&backs)).unwrap().count();create(&root,&backs,"second").unwrap();assert_eq!(n,fs::read_dir(object_dir(&backs)).unwrap().count());assert_eq!(n,2);
  fs::remove_file(root.join("assets/a.png")).unwrap();let dest=root.join("restored-copy");restore(&backs,&backs.join("first"),&dest).unwrap();assert_eq!(fs::read(dest.join("assets/a.png")).unwrap(),b"same image");assert!(!root.join("assets/a.png").exists());
  let m2=create(&root,&backs,"broken").unwrap();assert_eq!(m2.missing_references,vec!["assets/a.png"]);assert!(verify(&backs,&backs.join("broken")).is_err());
  let a=m.files.iter().find(|e|e.path=="assets/a.png").unwrap();fs::write(object_dir(&backs).join(&a.sha256),b"bad").unwrap();assert!(restore(&backs,&backs.join("first"),&root.join("must-not-exist")).is_err());assert!(!root.join("must-not-exist").exists());
  fs::remove_dir_all(root).unwrap();
 }
}
