use std::{fs, io::Write, path::{Path,PathBuf}, process, sync::atomic::{AtomicU64,Ordering}, time::{Duration,Instant,SystemTime,UNIX_EPOCH}};
use serde::{Deserialize,Serialize};
const NAME:&str=".write-lock";
static NEXT:AtomicU64=AtomicU64::new(0);
pub fn unique_token()->String{
    format!("{}-{}-{}",process::id(),SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos(),NEXT.fetch_add(1,Ordering::Relaxed))
}
fn local_host()->String{std::env::var("COMPUTERNAME").or_else(|_|std::env::var("HOSTNAME")).unwrap_or_default().to_lowercase()}
#[derive(Serialize,Deserialize)] struct Owner{pid:u32,token:String,host:String}
fn owner(dir:&Path)->Option<Owner>{
    let o:Owner=serde_json::from_str(&fs::read_to_string(dir.join("owner.json")).ok()?).ok()?;
    if o.pid==0 || o.token.is_empty() || o.token.len()>100 || !o.token.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'-'){return None} Some(o)
}
#[cfg(windows)]
fn definitely_dead(pid:u32)->bool{
    #[link(name="kernel32")] extern "system" {fn OpenProcess(access:u32,inherit:i32,pid:u32)->isize;fn CloseHandle(h:isize)->i32;fn GetLastError()->u32;fn GetExitCodeProcess(h:isize,code:*mut u32)->i32;}
    unsafe{
        let h=OpenProcess(0x1000,0,pid);
        if h==0{return GetLastError()==87}
        let mut code=259u32;let ok=GetExitCodeProcess(h,&mut code)!=0;CloseHandle(h);
        ok&&code!=259
    }
}
#[cfg(unix)]
fn definitely_dead(pid:u32)->bool{
    extern "C"{fn kill(pid:i32,sig:i32)->i32;}
    if pid>i32::MAX as u32{return false}
    unsafe{kill(pid as i32,0)!=0&&std::io::Error::last_os_error().raw_os_error()==Some(3)}
}
#[cfg(not(any(windows,unix)))]
fn definitely_dead(_pid:u32)->bool{false}
pub struct DataLock{held:PathBuf,meta:PathBuf,token:String}
impl DataLock{
    pub fn acquire(root:&Path)->Result<Self,String>{
        let meta=root.join(".flownote");fs::create_dir_all(&meta).map_err(|e|e.to_string())?;
        let token=unique_token();let candidate=meta.join(format!("{}-candidate-{}",NAME,token));let held=meta.join(NAME);
        fs::create_dir(&candidate).map_err(|e|e.to_string())?;
        let own=Owner{pid:process::id(),token:token.clone(),host:local_host()};
        let result=(||->Result<Self,String>{
            let data=serde_json::to_vec(&own).map_err(|e|e.to_string())?;
            fs::write(candidate.join("owner.json"),data).map_err(|e|e.to_string())?;
            let start=Instant::now();
            loop{
                if fs::rename(&candidate,&held).is_ok(){return Ok(Self{held,meta,token})}
                if let Some(stale)=owner(&held){if !local_host().is_empty() && stale.host==local_host() && definitely_dead(stale.pid){
                    let _=fs::rename(&held,meta.join(format!("{}-abandoned-{}",NAME,stale.token)));
                }}
                if start.elapsed()>Duration::from_secs(8){return Err("FlowNote 数据正在写入或锁所有者未知，未覆盖文件。".into())}
                std::thread::sleep(Duration::from_millis(35));
            }
        })();
        // Candidate may no longer exist after the successful atomic rename.
        let _=fs::remove_file(candidate.join("owner.json"));let _=fs::remove_dir(candidate);
        result
    }
}
impl Drop for DataLock{
    fn drop(&mut self){
        if owner(&self.held).map(|o|o.token==self.token).unwrap_or(false){
            let retired=self.meta.join(format!("{}-retired-{}",NAME,self.token));
            if fs::rename(&self.held,&retired).is_ok(){let _=fs::remove_file(retired.join("owner.json"));let _=fs::remove_dir(retired);}
        }
    }
}
// Never fall back to truncating an existing target. The unique temp is synced first; failed
// replacement leaves the original file untouched and returns a visible error.
pub fn atomic_bytes(target:&Path,content:&[u8])->Result<(),String>{
    let parent=target.parent().ok_or("No parent")?;fs::create_dir_all(parent).map_err(|e|e.to_string())?;
    let tmp=parent.join(format!(".flownote-tmp-{}",unique_token()));
    let result=(||{
        let mut file=fs::OpenOptions::new().write(true).create_new(true).open(&tmp).map_err(|e|e.to_string())?;
        file.write_all(content).map_err(|e|e.to_string())?;file.sync_all().map_err(|e|e.to_string())?;drop(file);
        for _ in 0..3{if fs::rename(&tmp,target).is_ok(){return Ok(())}std::thread::sleep(Duration::from_millis(50));}
        Err("原文件已保留，原子替换失败（可能被其他程序占用）。".into())
    })();
    if result.is_err(){let _=fs::remove_file(&tmp);} result
}
